import logging
from collections.abc import Mapping
from threading import RLock
from uuid import UUID

from nightdokk.app.node_watch import require_node
from nightdokk.app.session_executor import SessionExecutor
from nightdokk.app.session_host import SessionHost
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.stopping import SessionIsClosingError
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
    BranchFetchRefused,
    Session,
)
from nightdokk.core.ports import (
    BranchAdditions,
    BranchMovedError,
    ContainerNotStoppedError,
    NodeUnavailableError,
)
from nightdokk.core.secret_search import SecretSearchPort, secrets_report
from nightdokk.core.state_machine import TERMINAL_STATES

_logger = logging.getLogger(__name__)

SHOWN_FINDINGS = 20


class _StopAgainError(RuntimeError):
    pass


class _NoSearchError(RuntimeError):
    pass


class BranchFetcher:
    def __init__(
        self,
        *,
        repositories: SessionRepositories,
        host: SessionHost,
        environment: Mapping[str, str],
        secrets: SecretSearchPort | None = None,
    ) -> None:
        self._executor = SessionExecutor(repositories, host)
        self._environment = environment
        self._secrets = secrets
        self._sessions = repositories.sessions
        self._projects = repositories.projects
        self._execution = host.execution
        self._vcs = host.vcs
        self._clock = host.clock
        self._storage = host.storage
        self._lock = RLock()
        self._waits_for_node = False
        self._waits_for_search = False
        self._stop_failed: set[UUID] = set()

    def tick(self) -> None:
        for session in self._sessions.list_unfetched_sessions():
            self.fetch_once(session.id)

    def fetch_once(self, session_id: UUID) -> BranchFetch | None:
        with self._lock:
            session = self._sessions.get_session(session_id)
            is_over = session.state in TERMINAL_STATES or session.archived_at is not None
            if not is_over:
                return None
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
        except _NoSearchError:
            if not self._waits_for_search:
                _logger.warning("The search for secrets is not installed, so runs wait for it")
            self._waits_for_search = True
            return None
        except BranchMovedError as exc:
            _logger.warning("The branch fetch of session %s starts again: %s", session.id, exc)
            return None
        except (OSError, RuntimeError, ValueError) as exc:
            if not self._execution.is_available():
                self._report_wait(session, exc)
                return None
            _logger.warning("Branch fetch failed for session %s: %s", session.id, exc)
            result = BranchFetchFailed(at=self._clock.now(), error=str(exc))
        self._waits_for_node = False
        self._waits_for_search = False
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
        if not self._vcs.has_workspace(workspace):
            return BranchFetchDone(kind="no_workspace", at=self._clock.now())
        secrets = None if session.orchestrator is None else self._secrets
        if secrets is not None and not secrets.is_ready():
            raise _NoSearchError
        self._stop_so_no_commit_follows_the_fetch(session)
        project = self._projects.get_project(session.project_id)
        phrases = ForbiddenPhrases.load(self._environment)
        checked: BranchFetchRefused | str | None = None
        if phrases.rules or secrets is not None:
            added = self._vcs.added_by_branch(project.repo_path, workspace, session.branch_name)
            checked = self._check(added, phrases, secrets)
        if isinstance(checked, BranchFetchRefused):
            return checked
        fetched = self._vcs.fetch_branch(project.repo_path, workspace, session.branch_name, checked)
        kind = "fetched" if fetched.changed else "up_to_date"
        return BranchFetchDone(kind=kind, at=self._clock.now(), head=fetched.head)

    def _check(
        self, added: BranchAdditions, phrases: ForbiddenPhrases, secrets: SecretSearchPort | None
    ) -> BranchFetchRefused | str:
        reports: list[str] = []
        found: list[Finding] = []
        for text in added.texts:
            found.extend(findings_in_text(phrases, text.where, text.text))
        if found:
            shown = list(dict.fromkeys(found))[:SHOWN_FINDINGS]
            reports.append(render(shown, load_message(self._environment)))
        if secrets is not None and (leaks := secrets.find(added.texts)):
            reports.append(secrets_report(leaks, SHOWN_FINDINGS))
        if not reports:
            return added.head
        return BranchFetchRefused(at=self._clock.now(), report="\n\n".join(reports))
