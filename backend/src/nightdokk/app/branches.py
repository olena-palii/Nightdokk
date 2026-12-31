import logging
from collections.abc import Mapping
from pathlib import Path
from threading import RLock
from uuid import UUID

from nightdokk.app.node_watch import require_node
from nightdokk.app.session_executor import SessionExecutor
from nightdokk.app.session_host import SessionHost
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.core.forbidden import (
    Finding,
    ForbiddenPhrases,
    findings_in_text,
    load_message,
    render,
)
from nightdokk.core.models import (
    BranchFetch,
    BranchFetchDone,
    BranchFetchFailed,
    BranchFetchOffBranch,
    BranchFetchRefused,
    Session,
)
from nightdokk.core.ports import (
    BranchMovedError,
    ContainerNotStoppedError,
    NodeUnavailableError,
    OffBranchError,
    SessionIsClosingError,
)

_logger = logging.getLogger(__name__)

SHOWN_FINDINGS = 20


class _StopAgainError(RuntimeError):
    pass


class BranchFetcher:
    def __init__(
        self,
        *,
        repositories: SessionRepositories,
        host: SessionHost,
        environment: Mapping[str, str],
    ) -> None:
        self._executor = SessionExecutor(repositories, host)
        self._environment = environment
        self._sessions = repositories.sessions
        self._projects = repositories.projects
        self._execution = host.execution
        self._vcs = host.vcs
        self._clock = host.clock
        self._storage = host.storage
        self._lock = RLock()
        self._waits_for_node = False
        self._stop_failed: set[UUID] = set()

    def tick(self) -> None:
        for session in self._sessions.list_unfetched_sessions():
            self.fetch_once(session.id)

    def fetch_once(self, session_id: UUID) -> BranchFetch | None:
        with self._lock:
            session = self._sessions.get_session(session_id)
            return session.branch_fetch or self.fetch(session)

    def fetch(self, session: Session) -> BranchFetch | None:
        with self._lock:
            return self._record_fetch(session)

    def _record_fetch(self, session: Session) -> BranchFetch | None:
        try:
            result = self._attempt(session)
        except (NodeUnavailableError, _StopAgainError) as exc:
            self._report_wait(session, exc)
            return None
        except SessionIsClosingError:
            return None
        except BranchMovedError as exc:
            _logger.warning("The branch fetch of session %s starts again: %s", session.id, exc)
            return None
        except OffBranchError as exc:
            _logger.warning("Session %s left commits off its branch: %s", session.id, exc)
            result = BranchFetchOffBranch(at=self._clock.now(), report=str(exc))
        except (OSError, RuntimeError, ValueError) as exc:
            if not self._execution.is_available():
                self._report_wait(session, exc)
                return None
            _logger.warning("Branch fetch failed for session %s: %s", session.id, exc)
            result = BranchFetchFailed(at=self._clock.now(), error=str(exc))
        self._waits_for_node = False
        self._stop_failed.discard(session.id)
        with self._sessions.stream_transaction():
            current = self._sessions.get_session(session.id)
            self._sessions.update_session(current.validated_copy(branch_fetch=result))
        return result

    def _report_wait(self, session: Session, exc: Exception) -> None:
        if not self._waits_for_node:
            _logger.warning("A branch fetch waits for Podman, first for %s: %s", session.id, exc)
        self._waits_for_node = True

    def _stop_so_no_commit_follows_the_fetch(self, session: Session) -> None:
        require_node(self._execution)
        try:
            self._executor.stop_containers(session.id)
        except SessionIsClosingError:
            raise
        except (OSError, RuntimeError) as exc:
            require_node(self._execution)
            if session.id in self._stop_failed:
                raise ContainerNotStoppedError(exc) from exc
            self._stop_failed.add(session.id)
            raise _StopAgainError(str(exc)) from exc

    def _attempt(self, session: Session) -> BranchFetch:
        workspace = self._storage.workspace(session)
        if not workspace.exists():
            return BranchFetchDone(kind="no_workspace", at=self._clock.now())
        self._stop_so_no_commit_follows_the_fetch(session)
        project = self._projects.get_project(session.project_id)
        checked = self._check(project.repo_path, workspace, session.branch_name)
        if isinstance(checked, BranchFetchRefused):
            return checked
        fetched = self._vcs.fetch_branch(project.repo_path, workspace, session.branch_name, checked)
        kind = "fetched" if fetched.changed else "up_to_date"
        return BranchFetchDone(kind=kind, at=self._clock.now(), head=fetched.head)

    def _check(self, repo: Path, workspace: Path, branch: str) -> BranchFetchRefused | str | None:
        phrases = ForbiddenPhrases.load(self._environment)
        if not phrases.rules:
            return None
        found: list[Finding] = []
        additions = self._vcs.added_by_branch(repo, workspace, branch)
        for added in additions.texts:
            found.extend(findings_in_text(phrases, added.where, added.text))
        shown = list(dict.fromkeys(found))[:SHOWN_FINDINGS]
        if not shown:
            return additions.head
        report = render(shown, load_message(self._environment))
        return BranchFetchRefused(at=self._clock.now(), report=report)
