from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto


class Command(Enum):
    NOT_ASKED = auto()
    ASKED = auto()
    LOCKED = auto()
    PREPARING = auto()
    ENDED = auto()
    REFUSED = auto()
    CUT = auto()


class Stored(Enum):
    NOTHING = auto()
    PREPARING = auto()
    READY = auto()
    FAILED = auto()


class Answer(Enum):
    NOT_ASKED = auto()
    WAITING = auto()
    UNDER_WAY = auto()
    RESULT = auto()
    NOTHING = auto()
    LOST = auto()


class Protection(Enum):
    ONE_LOCK = auto()
    SEE_A_CUT = auto()
    OWN_SESSION = auto()
    ANSWER_AFTER_THE_FIRST_WORD = auto()
    WAIT_FOR_A_READER = auto()
    READERS_SHARE_THE_LOCK = auto()
    SETTLE_BESIDE_A_READER = auto()


@dataclass(frozen=True)
class State:
    button: Command = Command.NOT_ASKED
    terminal: Command = Command.NOT_ASKED
    stored: Stored = Stored.NOTHING
    answer: Answer = Answer.NOT_ASKED
    restarts: int = 0
    cuts: int = 0
    ended_by_a_restart: bool = False
    reader: Command = Command.NOT_ASKED
    disturbed_by_a_reader: bool = False


_HOLDS = {Command.LOCKED, Command.PREPARING}
_SILENT = {Command.ASKED, Command.LOCKED}


@dataclass(frozen=True)
class Model:
    without: frozenset[Protection] = frozenset()

    def _has(self, protection: Protection) -> bool:
        return protection not in self.without

    def shown(self, state: State) -> Answer:
        holders = {state.button, state.terminal}
        if not self._has(Protection.READERS_SHARE_THE_LOCK):
            holders.add(state.reader)
        held = holders & _HOLDS
        if state.stored is Stored.PREPARING and not held and self._has(Protection.SEE_A_CUT):
            return Answer.RESULT
        answers = {Stored.NOTHING: Answer.NOTHING, Stored.FAILED: Answer.RESULT}
        return answers.get(state.stored, Answer.UNDER_WAY)

    def next_states(self, state: State) -> Iterator[State]:
        if state.button is Command.NOT_ASKED:
            yield replace(state, button=Command.ASKED, answer=Answer.WAITING)
        if state.terminal is Command.NOT_ASKED:
            yield replace(state, terminal=Command.ASKED)
        if state.reader is Command.LOCKED:
            yield replace(state, reader=Command.ENDED)
        elif state.reader is Command.NOT_ASKED and not {state.button, state.terminal} & _HOLDS:
            yield replace(state, reader=Command.LOCKED)
        yield from self._start_of_nightdokk(state)
        yield from self._backend(state)
        for name in ("button", "terminal"):
            yield from self._command(state, name)

    def _start_of_nightdokk(self, state: State) -> Iterator[State]:
        if state.stored is not Stored.PREPARING or {state.button, state.terminal} & _HOLDS:
            return
        if state.reader is Command.LOCKED and not self._has(Protection.SETTLE_BESIDE_A_READER):
            yield replace(state, disturbed_by_a_reader=True)
        else:
            yield replace(state, stored=Stored.FAILED)

    def _backend(self, state: State) -> Iterator[State]:
        waits = self._has(Protection.ANSWER_AFTER_THE_FIRST_WORD)
        if state.answer is Answer.WAITING and not (waits and state.button in _SILENT):
            yield replace(state, answer=self.shown(state))
        if state.restarts == 0 and state.button is not Command.NOT_ASKED:
            lost = Answer.LOST if state.answer is Answer.WAITING else state.answer
            restarted = replace(state, restarts=1, answer=lost)
            if not self._has(Protection.OWN_SESSION) and state.button in _SILENT | _HOLDS:
                restarted = replace(restarted, button=Command.CUT, ended_by_a_restart=True)
            yield restarted

    def _command(self, state: State, name: str) -> Iterator[State]:
        own, other = state.button, state.terminal
        if name == "terminal":
            own, other = other, own
        if own in _SILENT | _HOLDS and state.cuts == 0:
            yield replace(state, **{name: Command.CUT}, cuts=1)
        if own is Command.ASKED and state.reader is Command.LOCKED:
            if not self._has(Protection.WAIT_FOR_A_READER):
                yield replace(state, **{name: Command.REFUSED}, disturbed_by_a_reader=True)
        elif own is Command.ASKED:
            refused = other in _HOLDS and self._has(Protection.ONE_LOCK)
            yield replace(state, **{name: Command.REFUSED if refused else Command.LOCKED})
        elif own is Command.LOCKED:
            yield replace(state, **{name: Command.PREPARING}, stored=Stored.PREPARING)
        elif own is Command.PREPARING:
            for result in (Stored.READY, Stored.FAILED):
                yield replace(state, **{name: Command.ENDED}, stored=result)


def broken(model: Model, state: State) -> set[str]:
    began = state.button in {Command.PREPARING, Command.ENDED}
    checks = {
        "two updates prepare at once": state.button is state.terminal is Command.PREPARING,
        "a restart of the backend ends the update": state.ended_by_a_restart,
        "a reader of the status gets in the way": state.disturbed_by_a_reader,
        "a press is answered as if nothing began": state.answer is Answer.NOTHING and began,
        "a cut update is shown as going on": state.stored is Stored.PREPARING
        and not {state.button, state.terminal} & _HOLDS
        and model.shown(state) is Answer.UNDER_WAY,
    }
    return {name for name, failed in checks.items() if failed}


def explore(model: Model) -> tuple[int, set[str]]:
    waiting = [State()]
    seen, found = set(waiting), set[str]()
    while waiting:
        state = waiting.pop()
        after = set(model.next_states(state))
        found |= broken(model, state)
        waiting.extend(after - seen)
        seen |= after
    return len(seen), found
