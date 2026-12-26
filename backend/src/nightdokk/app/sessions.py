from collections.abc import Callable, Generator, Mapping
from pathlib import Path
from threading import Lock
from uuid import UUID

from nightdokk.app import recovery
from nightdokk.app.containers import SessionContainers
from nightdokk.app.endings import Endings
from nightdokk.app.failed_starts import FailedStarts, UnsavedFailedStartError
from nightdokk.app.launching import LaunchPlace, container_spec
from nightdokk.app.log_readers import LogReaders
from nightdokk.app.reply_question import require_open_question
from nightdokk.app.session_host import SessionHost
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.stopping import StartGate
from nightdokk.app.stops import (
    Stopped,
    acknowledged,
    progress_changes,
    stop_changes,
    track_tool_calls,
    while_running,
)
from nightdokk.app.stream_files import (
    OUTPUT_FULL,
    LogReader,
    OutputLimits,
    OutputLine,
    ReplyFile,
    UploadStore,
    append_pending_line,
    archive_session_log,
    new_warnings,
    recover_pending_line,
)
from nightdokk.app.workspaces import (
    CloneSource,
    SharedWorkspace,
    prepare_workspace,
    worktree_path,
)
from nightdokk.core.models import (
    Artifact,
    DomainEvent,
    EventPayload,
    InputRequestedPayload,
    PausedLimitInfo,
    Recovery,
    Session,
    StateChangedPayload,
    StopKind,
    ToolCallPayload,
    UserReplyPayload,
    WarningPayload,
)
from nightdokk.core.ports import (
    CompletedEvent,
    ContainerInfo,
    ErrorEvent,
    NodeUnavailableError,
    ProviderEvent,
    ProviderPort,
    RateLimitEvent,
    RetryEvent,
    SessionIdEvent,
    StopEvent,
    TokenUsageEvent,
    ToolCallEvent,
    ToolResultEvent,
    UnknownProviderError,
    UsageRecord,
    WaitingInputEvent,
    WarningEvent,
)
from nightdokk.core.state_machine import TERMINAL_STATES, SessionState, transition


class SessionService:
    def __init__(
        self,
        *,
        repositories: SessionRepositories,
        host: SessionHost,
        providers: Mapping[str, ProviderPort],
        image: str,
    ) -> None:
        self._sessions = repositories.sessions
        self._events = repositories.events
        self._artifacts = repositories.artifacts
        self._uploads = UploadStore(repositories.artifacts, host.clock)
        self.host = host
        self._usage = repositories.usage
        self._limits = repositories.limits
        self._projects = repositories.projects
        self._execution = host.execution
        self._providers = providers
        self._vcs = host.vcs
        self._clock = host.clock
        self._storage = host.storage
        self._image = image
        self.starts = StartGate()
        limits = host.storage.max_events, host.storage.max_stream_bytes
        self._output = OutputLimits(repositories.events, *limits)
        self._ending = Endings()
        self.containers = SessionContainers(repositories, host.execution, host.clock)
        self._replying = Lock()
        self.readers = LogReaders(self, host.spawn)
        self.failed_starts = FailedStarts(self._save_failed_start)

    def _session_directory(self, session_id: UUID) -> Path:
        return self._storage.workspaces / str(session_id)

    def artifact_directory(self, session_id: UUID) -> Path:
        return self._storage.artifacts / str(session_id)

    def get_session(self, session_id: UUID) -> Session:
        return self._sessions.get_session(session_id)

    def list_sessions(
        self,
        *,
        project_id: UUID | None = None,
        state: SessionState | None = None,
        tag: str | None = None,
    ) -> list[Session]:
        return self._sessions.list_sessions(project_id=project_id, state=state, tag=tag)

    def events_after(self, session_id: UUID, after_id: int) -> list[DomainEvent]:
        return self._events.list_events(session_id, after_id=after_id)

    def list_artifacts(self, session_id: UUID) -> list[Artifact]:
        self._sessions.get_session(session_id)
        return self._artifacts.list_artifacts(session_id)

    def _event(self, session: Session, payload: EventPayload) -> DomainEvent:
        return self._events.append_event(
            session.id, payload.kind, payload.model_dump_json(), self._clock.now()
        )

    def _open_question(self, session: Session, state: SessionState) -> int | None:
        if state != SessionState.WAITING_INPUT:
            return None
        return self._events.list_events(session.id, kind="input_requested")[-1].id

    def _move(
        self,
        session: Session,
        state: SessionState,
        *,
        paused: PausedLimitInfo | None = None,
        error: str | Stopped | None = None,
    ) -> Session:
        state = transition(session.state, state)
        updated = session.validated_copy(
            paused_limit=paused,
            question_id=self._open_question(session, state),
            **progress_changes(session, state, self._clock.now()),
            **stop_changes(session, error),
        )
        with self._sessions.stream_transaction():
            self._sessions.update_session(updated)
            self._event(updated, StateChangedPayload(state=state))
        return updated

    def start(
        self,
        session: Session,
        prompt: str,
        *,
        tags: tuple[str, ...] = (),
        source: CloneSource | SharedWorkspace | None = None,
    ) -> Session:
        if session.state != SessionState.QUEUED:
            raise ValueError("A new session must be queued")
        with self.starts.starting():
            provider = self._providers.get(session.provider)
            if provider is None:
                raise UnknownProviderError(session.provider)
            command = provider.build_command(prompt, None, session.mode)
            if source is None:
                project = self._projects.get_project(session.project_id)
                source = CloneSource(worktree_path(self._vcs, project, session.source_ref))
            for root in (self._storage.workspaces, self._storage.artifacts):
                self._execution.check_disk_space_bytes(root)
            with self._sessions.stream_transaction():
                self._sessions.create_session(session, tags)
                session = self._move(session, SessionState.PROVISIONING)
            try:
                self._session_directory(session.id).mkdir()
                self.artifact_directory(session.id).mkdir()
                folders = (self._storage.workspace(session), self.artifact_directory(session.id))
                prepare_workspace(self._vcs, source, session, folders)
                return self._launch(session, command)
            except Exception as exc:
                if (current := self._fail_start(session.id, str(exc))).state != SessionState.FAILED:
                    return current
                raise

    def _fail_start(self, session_id: UUID, error: str) -> Session:
        try:
            while True:
                self._ending.wait_until_settled(session_id)
                settled = self._save_failed_start(session_id, error)
                if settled is not None:
                    return settled
        except Exception as exc:
            self.failed_starts.note_unsaved(session_id, error)
            raise UnsavedFailedStartError(error) from exc

    def _save_failed_start(self, session_id: UUID, error: str) -> Session | None:
        with self._sessions.stream_transaction():
            current = self._sessions.get_session(session_id)
            if current.state != SessionState.PROVISIONING:
                return current
            if self._ending.ends(session_id):
                return None
            return self._move(current, SessionState.FAILED, error=error)

    def _launch(self, session: Session, command: tuple[str, ...]) -> Session:
        repository = self._projects.get_project(session.project_id).repo_path
        place = LaunchPlace(
            repository,
            self._vcs.remote_url(repository),
            self._storage.workspace(session),
            self.artifact_directory(session.id),
            self._image,
        )
        spec = container_spec(session, self._providers[session.provider], command, place)
        while True:
            self._ending.wait_until_free(session.id)
            with self._sessions.stream_transaction():
                current = self._sessions.get_session(session.id)
                if current.state != session.state:
                    return current
                if self._ending.begin_container_change(session.id):
                    break
        with self._ending.changing_containers(session.id):
            if session.state != SessionState.PROVISIONING:
                self.containers.stop_all(session.id)
            new = self._execution.start_container(spec)
            clean = session.recovery.validated_copy(failed_resumes=0, problem=None)
            session = session.validated_copy(container_id=new, recovery=clean, stream_line_offset=0)
            try:
                session = self._move(session, SessionState.RUNNING)
            except Exception:
                self.containers.stop(session.id, new)
                raise
        self.readers.start(session.id, new)
        return session

    def change_containers(self, session_id: UUID, change: Callable[[Session], None]) -> None:
        with self.starts.starting(), self._ending.changing_if_free(session_id) as free:
            if free:
                change(self._sessions.get_session(session_id))

    def archive_log(self, session_id: UUID) -> None:
        stream = self.artifact_directory(session_id) / "stream.jsonl"
        limit = self._storage.max_stream_bytes
        archive_session_log(self._pending_path(session_id), stream, limit)

    def _end(
        self,
        session_id: UUID,
        state: SessionState,
        error: str | Stopped | None,
        still: Callable[[Session], bool],
    ) -> Session:
        while True:
            self._ending.wait_for_launch(session_id)
            with self._sessions.stream_transaction():
                session = self._sessions.get_session(session_id)
                if session.id in self._ending or not still(session):
                    return session
                if self._ending.claim(session_id):
                    break
        with self._ending.finishing(session_id):
            self.containers.stop_all(session_id)
            with self._sessions.stream_transaction():
                state, error = self._ending.outcome(session_id, state, error)
                ended = self._move(self._sessions.get_session(session_id), state, error=error)
            self.archive_log(session_id)
        return ended

    def cancel(self, session_id: UUID) -> Session:
        return self._ending.cancel(session_id, self._end, self.get_session)

    def stop(
        self, session_id: UUID, kind: StopKind, still: Callable[[Session], bool] = lambda _: True
    ) -> Session:
        return self._end(session_id, SessionState.FAILED, Stopped.of(kind), while_running(still))

    def acknowledge_stop(self, session_id: UUID, number: int) -> Session:
        with self._sessions.stream_transaction():
            session = acknowledged(self._sessions.get_session(session_id), number)
            self._sessions.update_session(session)
        return session

    def reply(
        self, session_id: UUID, question: int, text: str, files: tuple[ReplyFile, ...] = ()
    ) -> Session:
        with self.starts.starting(), self._replying:
            with self._sessions.stream_transaction():
                session = self._sessions.get_session(session_id)
                require_open_question(session, question)
                directory = self.artifact_directory(session_id)
                attachments = self._uploads.store_all(directory, session_id, files)
                self._event(session, UserReplyPayload(text=text, files=tuple(attachments)))
            session = session.validated_copy(recovery=Recovery())
            return self._resume(session, "\n".join((text, *attachments)))

    def resume_limit(self, session_id: UUID) -> Session:
        session = self._sessions.get_session(session_id)
        if session.paused_limit is None or session.paused_limit.resume_at > self._clock.now():
            raise ValueError("The session has no expired quota pause")
        with self.starts.starting():
            return self._resume(session, "Continue the previous task.")

    def fail_reading(self, session_id: UUID, error: str) -> None:
        self._end(session_id, SessionState.FAILED, error, while_running(lambda _: True))

    def hold_for_problem(self, session_id: UUID, expected: SessionState, error: Exception) -> None:
        down = isinstance(error, NodeUnavailableError) or not self._execution.is_available()
        if not down and expected == SessionState.RUNNING:
            return
        with self._sessions.stream_transaction():
            session = self._sessions.get_session(session_id)
            if not self._ending.claim_hold(session, expected):
                return
        with self._ending.finishing(session_id), self._sessions.stream_transaction():
            session = self._sessions.get_session(session_id)
            outcome = recovery.hold_for_problem(session, str(error), self._clock.now(), not down)
            if isinstance(outcome, recovery.Fail) and self._ending.is_cancelled(session_id):
                return
            self._hold(session, outcome)
        if isinstance(outcome, recovery.Fail):
            self.archive_log(session_id)

    def _resume(self, session: Session, prompt: str) -> Session:
        if session.provider_session_id is None:
            raise ValueError("The provider has not reported a resumable session ID")
        command = self._providers[session.provider].build_command(
            prompt, session.provider_session_id, session.mode
        )
        return self._launch(session, command)

    def _handle(self, session: Session, event: ProviderEvent) -> Session:
        match event:
            case SessionIdEvent(session_id=identifier):
                session = session.validated_copy(provider_session_id=identifier)
                self._sessions.update_session(session)
            case TokenUsageEvent(model=model, counts=counts):
                self._usage.record_usage(
                    UsageRecord(
                        session.id, session.provider, "default", model, counts, self._clock.now()
                    )
                )
            case ToolCallEvent(name=name):
                self._event(session, ToolCallPayload(name=name))
            case StopEvent(stop=kind, message=message):
                return self._move(session, SessionState.FAILED, error=Stopped(kind, message))
            case WaitingInputEvent(prompt=prompt):
                self._event(session, InputRequestedPayload(prompt=prompt))
                return self._move(session, SessionState.WAITING_INPUT)
            case RateLimitEvent() | RetryEvent():
                outcome = recovery.hold_for_event(self._limits, session, event, self._clock.now())
                return self._hold(session, outcome)
            case CompletedEvent():
                return self._move(session, SessionState.COMPLETED)
            case ErrorEvent(message=message):
                return self._move(session, SessionState.FAILED, error=message)
            case WarningEvent() | ToolResultEvent():
                pass
        return session

    def _hold(self, session: Session, outcome: recovery.Hold | recovery.Fail) -> Session:
        if isinstance(outcome, recovery.Fail):
            return self._move(session, SessionState.FAILED, error=outcome.message)
        paused = PausedLimitInfo(resume_at=outcome.resume_at)
        held = session.validated_copy(recovery=outcome.recovery)
        if session.state == SessionState.RUNNING:
            return self._move(held, SessionState.PAUSED_LIMIT, paused=paused)
        held = held.validated_copy(paused_limit=paused)
        self._sessions.update_session(held)
        return held

    def reattach(self, session: Session, container: ContainerInfo) -> None:
        if session.container_id != container.id:
            session = session.validated_copy(container_id=container.id, stream_line_offset=0)
            self._sessions.update_session(session)
        if session.state == SessionState.PROVISIONING:
            self._move(session, SessionState.RUNNING)
        if container.running:
            self.readers.start(session.id, container.id)
        else:
            self.consume_logs(session.id)

    def fail_missing_container(self, session: Session) -> Session:
        updated = self._move(session, SessionState.FAILED, error="Managed container is missing")
        self.archive_log(session.id)
        return updated

    def _pending_path(self, session_id: UUID) -> Path:
        return self._session_directory(session_id) / "stream.pending"

    def consume_logs(self, session_id: UUID) -> Session:
        session = self._sessions.get_session(session_id)
        container_id = session.container_id
        if session.state != SessionState.RUNNING or container_id is None:
            raise ValueError("A running session with a container is required")
        reader = LogReader(
            session_id,
            container_id,
            self._providers[session.provider],
            self.artifact_directory(session_id) / "stream.jsonl",
        )
        with self._sessions.stream_transaction():
            session = self._sessions.get_session(session_id)
            recover_pending_line(self._pending_path(session.id), reader.stream, session)
        lines = self._execution.stream_logs(container_id)
        try:
            for index, line in enumerate(lines):
                if index < session.stream_line_offset:
                    continue
                session, stop = self._consume_line(reader, index, line)
                if stop:
                    return session
        finally:
            if isinstance(lines, Generator):
                lines.close()
        return self._finish_stream(reader)

    def _reading(self, session: Session, reader: LogReader) -> bool:
        return session.container_id == reader.container_id and self._ending.allows_reading(session)

    def _consume_line(self, reader: LogReader, index: int, text: str) -> tuple[Session, bool]:
        line = OutputLine(index, text.encode("utf-8"), reader.provider.parse_stream_line(text))
        full = self._output.is_full(reader, line)
        session = self._sessions.get_session(reader.session_id)
        if self._reading(session, reader) and index >= session.stream_line_offset:
            self.containers.clean_up_before_ending(reader, line, full=full)
        with self._sessions.stream_transaction():
            session = self._sessions.get_session(reader.session_id)
            if not self._reading(session, reader):
                return session, True
            if index < session.stream_line_offset:
                return session, False
            recover_pending_line(self._pending_path(session.id), reader.stream, session)
            if full:
                session = self._move(session, SessionState.FAILED, error=OUTPUT_FULL)
            else:
                session = self._record_line(reader, session, line)
        if session.state in TERMINAL_STATES:
            self.archive_log(reader.session_id)
        return session, session.state != SessionState.RUNNING

    def _record_line(self, reader: LogReader, session: Session, line: OutputLine) -> Session:
        size = reader.stream.stat().st_size if reader.stream.exists() else 0
        warnings = new_warnings(line.events, self._events, reader.session_id)
        events = [event for event in line.events if not isinstance(event, WarningEvent)]
        checkpoint = f"{session.container_id}\n{session.stream_line_offset}\n{size}\n"
        append_pending_line(self._pending_path(session.id), reader.stream, line.raw, checkpoint)
        session = session.validated_copy(
            stream_line_offset=line.index + 1, last_activity_at=self._clock.now()
        )
        self._sessions.update_session(session)
        written = session
        for shape in warnings:
            self._event(
                session,
                WarningPayload(shape=shape, provider=session.provider, stream_offset=size),
            )
        for event in events:
            tracked = track_tool_calls(session, event)
            session = self._handle(recovery.progressed(tracked, event), event)
            if session.state != SessionState.RUNNING:
                break
        if session.state == SessionState.RUNNING and session != written:
            self._sessions.update_session(session)
        return session

    def _finish_stream(self, reader: LogReader) -> Session:
        session = self._sessions.get_session(reader.session_id)
        if not self._reading(session, reader):
            return session
        code = self._execution.inspect_container(reader.container_id).exit_code
        available = code == 0 or self._execution.is_available()
        self.containers.close_network(session.id, reader.container_id)
        with self._sessions.stream_transaction():
            session = self._sessions.get_session(reader.session_id)
            if not self._reading(session, reader):
                return session
            if code == 0:
                session = self._move(session, SessionState.COMPLETED)
            else:
                now = self._clock.now()
                session = self._hold(session, recovery.hold_for_exit(session, code, now, available))
        if session.state in TERMINAL_STATES:
            self.archive_log(reader.session_id)
        return session
