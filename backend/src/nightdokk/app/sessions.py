from collections.abc import Callable, Generator, Iterable, Mapping
from dataclasses import replace
from functools import partial
from pathlib import Path
from threading import Lock
from uuid import UUID

from nightdokk.app import recovery
from nightdokk.app.launching import LaunchPlace, check_workspace, container_spec
from nightdokk.app.log_readers import LogReaders
from nightdokk.app.reply_question import require_open_question
from nightdokk.app.session_executor import SessionExecutor
from nightdokk.app.session_host import SessionHost
from nightdokk.app.session_repositories import SessionRepositories
from nightdokk.app.sign_ins import SignIns
from nightdokk.app.stopping import StartGate
from nightdokk.app.stops import (
    Stopped,
    acknowledged,
    track_tool_calls,
    while_running,
)
from nightdokk.app.stream_files import (
    OUTPUT_FULL,
    LogReader,
    OutputLimits,
    OutputLine,
    ReplyFile,
    SavedLog,
    UploadStore,
    new_warnings,
)
from nightdokk.app.waiting_actions import WaitingActions
from nightdokk.app.workspaces import (
    CloneSource,
    SharedWorkspace,
    prepare_workspace,
    worktree_path,
)
from nightdokk.core.connection import ConnectionLostEvent, ReconnectingEvent
from nightdokk.core.endings import Ending
from nightdokk.core.models import (
    Artifact,
    DomainEvent,
    InputRequestedPayload,
    Recovery,
    ResumeProblem,
    Session,
    StopKind,
    ToolCallPayload,
    UserReplyPayload,
    WarningPayload,
)
from nightdokk.core.ports import (
    CompletedEvent,
    ContainerInfo,
    ConversationLostEvent,
    ErrorEvent,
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
from nightdokk.core.state_machine import SessionState

CONTINUE = "Continue the previous task."
CONTINUE_A_CUT_OFF_ANSWER = (
    "The connection was lost and your last answer was cut off. Some of what you did may already "
    "have taken effect. Before you repeat a step, check whether your last commit, push, `gh` call "
    f"or other command already happened. Then go on. {CONTINUE}"
)
SILENT = "No output after the connection was lost"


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
        self.sign_ins = SignIns(host, repositories.sign_ins, providers)
        self.executor = SessionExecutor(repositories, host)
        self.containers = self.executor.containers
        self._states = self.executor.states
        self._replying = Lock()
        self.logs = self.executor.logs
        self.readers = LogReaders(self, host.spawn)
        self.failed_starts = self.executor.failed_starts
        self.waiting_actions = WaitingActions(self.executor, self.starts, host.spawn)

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

    def list_resumable_sessions(self) -> list[Session]:
        return self._sessions.list_resumable_sessions()

    def events_after(self, session_id: UUID, after_id: int) -> list[DomainEvent]:
        return self._events.list_events(session_id, after_id=after_id)

    def list_artifacts(self, session_id: UUID) -> list[Artifact]:
        self._sessions.get_session(session_id)
        return self._artifacts.list_artifacts(session_id)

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
                if isinstance(source, SharedWorkspace):
                    source.save_taking_over(session)
                session = self._states.move(session, SessionState.PROVISIONING)
            try:
                self._session_directory(session.id).mkdir()
                self.artifact_directory(session.id).mkdir()
                folders = (self._storage.workspace(session), self.artifact_directory(session.id))
                prepare_workspace(self._vcs, source, session, folders)
                return self._launch(session, command)
            except Exception as exc:
                current = self.executor.fail_start(session.id, str(exc))
                if current.state != SessionState.FAILED:
                    return current
                raise

    def _launch(
        self,
        session: Session,
        command: tuple[str, ...],
        *,
        is_held: bool = False,
        save_with: Callable[[], None] = lambda: None,
    ) -> Session:
        repository = self._projects.get_project(session.project_id).repo_path
        remote_url = self._vcs.remote_url(repository)
        workspace = self._storage.workspace(session)
        check_workspace(self._execution, session.provider, workspace)
        place = LaunchPlace(
            remote_url,
            self._vcs.manifest_names(repository),
            workspace,
            self.artifact_directory(session.id),
            self._image,
        )

        def starts() -> bool:
            if is_held and not self._still_holds(session.provider):
                return False
            self.sign_ins.note_start(session, is_held=is_held)
            return True

        spec = container_spec(session, self._providers[session.provider], command, place)
        session = self.executor.launch(session, replace(spec, may_start=starts), save_with)
        if session.state == SessionState.RUNNING and session.container_id is not None:
            self.readers.start(session.id, session.container_id)
        return session

    def change_containers(self, session_id: UUID, change: Callable[[Session], None]) -> None:
        with self.starts.starting():
            self.executor.change_containers(session_id, change)

    def cancel(self, session_id: UUID) -> Session:
        session, is_new = self.executor.accept_cancel(session_id)
        if is_new:
            self.waiting_actions.carry_out_soon(session_id)
        return session

    def archive(self, session_id: UUID) -> Session:
        if self._sessions.get_session(session_id).orchestrator is not None:
            raise ValueError("The workflow run archives its own sessions")
        session, is_new = self.executor.accept_archive(session_id)
        if is_new:
            self.waiting_actions.carry_out_soon(session_id)
        return session

    def archive_steps(self, steps: Iterable[UUID], end_run: Callable[[], None]) -> None:
        for session_id in self.executor.accept_archives(steps, end_run):
            self.waiting_actions.carry_out_soon(session_id)

    def stop(
        self, session_id: UUID, kind: StopKind, still: Callable[[Session], bool] = lambda _: True
    ) -> Session:
        return self.executor.end(session_id, Stopped.of(kind), while_running(still))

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
                self._states.event(session, UserReplyPayload(text=text, files=tuple(attachments)))
            session = session.validated_copy(recovery=Recovery())
            return self._resume(session, "\n".join((text, *attachments)))

    def resume_limit(self, session_id: UUID) -> Session:
        session = self._sessions.get_session(session_id)
        if session.paused_limit is None or session.paused_limit.resume_at > self._clock.now():
            raise ValueError("The session has no expired quota pause")
        with self.starts.starting():
            cut_off = session.recovery.lost_connections > 0
            prompt = CONTINUE_A_CUT_OFF_ANSWER if cut_off else CONTINUE
            return self._resume(session, prompt, is_held=True)

    def continue_work(
        self, session: Session, prompt: str, save_with: Callable[[], None]
    ) -> Session:
        with self.starts.starting():
            for root in (self._storage.workspaces, self._storage.artifacts):
                self._execution.check_disk_space_bytes(root)
            fresh = session.validated_copy(branch_fetch=None, recovery=Recovery())
            return self._launch(fresh, self._resume_command(fresh, prompt), save_with=save_with)

    def _still_holds(self, provider: str) -> bool:
        connections = self.host.connections
        return connections.check_now(provider) and connections.holds(provider)

    def fail_reading(self, read: Session, error: str) -> None:
        same = while_running(lambda current: current.container_id == read.container_id)
        self.executor.end(read.id, error, same)

    def hold_for_problem(self, expected: Session, error: Exception) -> None:
        self.executor.hold_for_problem(expected, error)

    def wait_for_connection(self, session_id: UUID, still: Callable[[Session], bool]) -> Session:
        return self.executor.wait_for_connection(session_id, SILENT, while_running(still))

    def wait_for_learned_reset(self, expected: Session) -> bool:
        hold = recovery.hold_for_learned_reset(self._limits, expected, self._clock.now())
        if hold is not None:
            self.executor.change_pause(expected, hold)
        return hold is not None

    def note_problem(self, expected: Session, found: ResumeProblem) -> None:
        self.executor.note_problem(expected, found)

    def _resume(self, session: Session, prompt: str, *, is_held: bool = False) -> Session:
        return self._launch(session, self._resume_command(session, prompt), is_held=is_held)

    def _resume_command(self, session: Session, prompt: str) -> tuple[str, ...]:
        if session.provider_session_id is None:
            raise ValueError("The provider has not reported a resumable session ID")
        return self._providers[session.provider].build_command(
            prompt, session.provider_session_id, session.mode
        )

    def _stop_or_wait(self, session: Session, event: StopEvent) -> Session:
        if event.stop == StopKind.SIGN_IN and session.provider_session_id is not None:
            outcome = recovery.hold_for_sign_in(session, event.message, self._clock.now())
            return self._states.hold(session, outcome)
        return self._states.save_failure(session, Stopped(event.stop, event.message))

    def _handle(self, session: Session, event: ProviderEvent) -> Session:
        match event:
            case SessionIdEvent(session_id=identifier):
                session = session.validated_copy(provider_session_id=identifier)
                self._sessions.update_session(session)
            case TokenUsageEvent(model=model, counts=counts, total_of=total_of):
                self._usage.record_usage(
                    UsageRecord(
                        session.id,
                        session.provider,
                        "default",
                        model,
                        counts,
                        self._clock.now(),
                        (session.provider_session_id or "", total_of),
                    )
                )
            case ToolCallEvent(name=name):
                self._states.event(session, ToolCallPayload(name=name))
            case StopEvent():
                return self._stop_or_wait(session, event)
            case WaitingInputEvent(prompt=prompt):
                asked = self._states.event(session, InputRequestedPayload(prompt=prompt))
                ending = Ending(state=SessionState.WAITING_INPUT, question_id=asked.id)
                return self._states.save_ending(session, ending)
            case RateLimitEvent() | RetryEvent() | ConnectionLostEvent():
                outcome = recovery.hold_for_event(self._limits, session, event, self._clock.now())
                return self._states.hold(session, outcome)
            case CompletedEvent():
                return self._states.save_ending(session, Ending(state=SessionState.COMPLETED))
            case ErrorEvent(message=message) | ConversationLostEvent(message=message):
                return self._states.save_failure(session, message)
            case WarningEvent() | ToolResultEvent() | ReconnectingEvent():
                pass
        return session

    def reattach(self, session: Session, container: ContainerInfo) -> None:
        if not container.running:
            self.readers.note_ended(container.id)
        self.executor.reattach(session, container)

    def fail_missing_container(self, session: Session) -> Session:
        return self.executor.fail_missing_container(session)

    def consume_logs(self, session_id: UUID) -> Session:
        session = self._sessions.get_session(session_id)
        container_id = session.container_id
        if session.state != SessionState.RUNNING or container_id is None:
            raise ValueError("A running session with a container is required")
        reader = LogReader(
            session_id,
            container_id,
            self._providers[session.provider],
            SavedLog(
                self.artifact_directory(session_id) / "stream.jsonl",
                self.logs.pending_path(session_id),
            ),
        )
        with self._sessions.stream_transaction():
            session = self._sessions.get_session(session_id)
            reader.saved.open(session)
        lines = self.readers.open_log(container_id)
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
        return (
            session.state == SessionState.RUNNING
            and session.container_id == reader.container_id
            and not session.is_finishing
        )

    def _consume_line(self, reader: LogReader, index: int, text: str) -> tuple[Session, bool]:
        line = OutputLine(index, text.encode("utf-8"), reader.provider.parse_stream_line(text))
        session = self._sessions.get_session(reader.session_id)
        full = self._output.is_full(reader, line, session)
        if full or line.ending() is not None:
            if self._reading(session, reader) and index < session.stream_line_offset:
                return session, False
            return self._report_end(reader, line, full=full), True
        with self._sessions.stream_transaction():
            session = self._sessions.get_session(reader.session_id)
            if not self._reading(session, reader):
                return session, True
            if index >= session.stream_line_offset:
                session = self._record_line(reader, session, line)
        return session, session.ending

    def _report_end(self, reader: LogReader, line: OutputLine, *, full: bool) -> Session:
        def still(session: Session) -> bool:
            return self._reading(session, reader) and line.index >= session.stream_line_offset

        def save(session: Session) -> Session:
            if full:
                return self._states.save_failure(session, OUTPUT_FULL)
            return self._record_line(reader, session, line)

        return self.executor.report(reader.session_id, still, save)

    def _record_line(self, reader: LogReader, session: Session, line: OutputLine) -> Session:
        warnings = new_warnings(line.events, self._events, reader.session_id)
        found = [event for event in line.events if not isinstance(event, WarningEvent)]
        events = recovery.with_known_limits(
            self._limits, session.provider, found, self._clock.now()
        )
        position = reader.saved.save(line.raw, session)
        proven = line.is_surely_from_the_agent()
        offset = line.index + 1 if proven else session.stream_line_offset
        session = session.validated_copy(
            stream_line_offset=offset, last_activity_at=self._clock.now()
        )
        self._sessions.update_session(session)
        written = session
        session = recovery.follow_reconnects(session, line.events)
        self.sign_ins.note_output(session, events)
        for shape in warnings:
            self._states.event(
                session,
                WarningPayload(shape=shape, provider=session.provider, stream_offset=position),
            )
        for event in events:
            tracked = track_tool_calls(session, event)
            session = self._handle(recovery.progressed(tracked, event), event)
            if session.ending:
                break
        if not session.ending and session != written:
            self._sessions.update_session(session)
        return session

    def _finish_stream(self, reader: LogReader) -> Session:
        session = self._sessions.get_session(reader.session_id)
        if not self._reading(session, reader):
            return session
        code = self._execution.inspect_container(reader.container_id).exit_code
        available = code == 0 or self._execution.is_available()
        if not available:
            self.readers.keep_for_later(session)

        def save(session: Session) -> Session:
            if code == 0:
                return self._states.save_failure(session, recovery.UNFINISHED)
            now = self._clock.now()
            return self._states.hold(session, recovery.hold_for_exit(session, code, now, available))

        return self.executor.report(session.id, partial(self._reading, reader=reader), save)
