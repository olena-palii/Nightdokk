from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto

COPY_DAYS = 1
FILE_DAYS = 2
SESSIONS = 3


class Run(Enum):
    WORKING = auto()
    FAILED = auto()
    OVER = auto()


class Archive(Enum):
    NONE = auto()
    WAITING = auto()
    DONE = auto()


class Protection(Enum):
    WAITING_KEEPS_COPY = auto()
    EVERY_SESSION_IS_OLD_ENOUGH = auto()
    ARCHIVES_END_THE_RUN = auto()
    FETCH_BEFORE_DELETE = auto()
    FILES_FOLLOW_THEIR_OWN_SESSION = auto()


@dataclass(frozen=True)
class Session:
    archive: Archive = Archive.NONE
    days: int = 0
    files: bool = True


@dataclass(frozen=True)
class State:
    run: Run = Run.WORKING
    sessions: tuple[Session, ...] = (Session(),)
    copy: bool = True
    fetched: bool = False
    deletes_copy: bool = False
    deletes_files: tuple[int, ...] = ()
    failures: int = 1


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def _has(self, protection: Protection) -> bool:
        return self.without is not protection

    def next_states(self, state: State) -> Iterator[State]:
        yield from self._run(state)
        yield from self._archives(state)
        yield from self._cleanup(state)
        aged = tuple(
            replace(one, days=min(one.days + 1, FILE_DAYS)) if one.archive is Archive.DONE else one
            for one in state.sessions
        )
        yield replace(state, sessions=aged)

    def _run(self, state: State) -> Iterator[State]:
        if state.run is Run.WORKING:
            yield replace(state, run=Run.FAILED)
            if len(state.sessions) < SESSIONS:
                yield replace(state, sessions=(*state.sessions, Session()), fetched=False)
        if state.run is Run.OVER:
            return
        archived = tuple(replace(one, archive=Archive.WAITING) for one in state.sessions)
        yield replace(state, run=Run.OVER, sessions=archived)
        if not self._has(Protection.ARCHIVES_END_THE_RUN):
            yield replace(state, sessions=archived)

    def _archives(self, state: State) -> Iterator[State]:
        for index, one in enumerate(state.sessions):
            if one.archive is Archive.WAITING:
                done = replace(one, archive=Archive.DONE)
                yield replace(state, sessions=_with(state.sessions, index, done))
        if state.copy and state.sessions[-1].archive is Archive.DONE and not state.fetched:
            yield replace(state, fetched=True)

    def _copy_is_expired(self, state: State) -> bool:
        def keeps(one: Session) -> bool:
            if one.archive is not Archive.DONE:
                return self._has(Protection.WAITING_KEEPS_COPY)
            return one.days < COPY_DAYS and self._has(Protection.EVERY_SESSION_IS_OLD_ENOUGH)

        last = state.sessions[-1]
        if last.archive is not Archive.DONE or last.days < COPY_DAYS:
            return False
        return not any(keeps(one) for one in state.sessions)

    def _files_are_expired(self, state: State, one: Session) -> bool:
        own = self._has(Protection.FILES_FOLLOW_THEIR_OWN_SESSION)
        decides = one if own else state.sessions[-1]
        return decides.archive is Archive.DONE and decides.days >= FILE_DAYS

    def _cleanup(self, state: State) -> Iterator[State]:
        if state.deletes_copy or state.deletes_files:
            copy = state.copy and not state.deletes_copy
            kept = tuple(
                replace(one, files=one.files and index not in state.deletes_files)
                for index, one in enumerate(state.sessions)
            )
            idle = replace(state, deletes_copy=False, deletes_files=())
            yield replace(idle, copy=copy, sessions=kept)
            if state.failures:
                yield replace(idle, failures=state.failures - 1)
            return
        safe = state.fetched or not self._has(Protection.FETCH_BEFORE_DELETE)
        copy = state.copy and safe and self._copy_is_expired(state)
        files = tuple(
            index
            for index, one in enumerate(state.sessions)
            if one.files and self._files_are_expired(state, one)
        )
        if copy or files:
            yield replace(state, deletes_copy=copy, deletes_files=files)


def _with(sessions: tuple[Session, ...], index: int, one: Session) -> tuple[Session, ...]:
    return (*sessions[:index], one, *sessions[index + 1 :])


def _is_older(one: Session, days: int) -> bool:
    return one.archive is Archive.DONE and one.days >= days


def broken(state: State) -> set[str]:
    checks = {
        "the copy of a session that is not archived is deleted": not state.copy
        and any(one.archive is not Archive.DONE for one in state.sessions),
        "the copy is deleted too early": not state.copy
        and not all(_is_older(one, COPY_DAYS) for one in state.sessions),
        "commits are deleted before they are fetched": not state.copy and not state.fetched,
        "saved files are deleted too early": any(
            not one.files and not _is_older(one, FILE_DAYS) for one in state.sessions
        ),
    }
    return {name for name, failed in checks.items() if failed}


@dataclass(frozen=True)
class Explored:
    states: int
    broken: set[str]


def explore(model: Model) -> Explored:
    start = State()
    seen, waiting, found = {start}, [start], set[str]()
    while waiting:
        state = waiting.pop()
        found |= broken(state)
        following = set(model.next_states(state)) - {state}
        if not following and (state.copy or any(one.files for one in state.sessions)):
            found.add("something is never deleted")
        fresh = following - seen
        seen |= fresh
        waiting.extend(fresh)
    return Explored(len(seen), found)
