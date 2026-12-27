from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

USUAL_PORT = "1"
OTHER_PORT = "2"
ACTORS = ("computer", "device")


class Protection(StrEnum):
    SAVED_FIRST = "a removal is saved before it counts and is reported"
    COOKIE_AFTER_SAVE = "a device gets its cookie after it is saved"
    ONE_WRITE = "turning off forgets the access and its devices in one write"
    ONE_AT_A_TIME = "a change of the devices is not interrupted by another"
    PORT_KEPT = "access that was on waits for its old port"
    ABSENCE_IS_NO_ADDRESS = "a missing network, port or site forgets nothing"
    NEW_ADDRESS_FORGETS = "a new address forgets the devices"
    SAVED_BEFORE_SERVING = "a new address is saved before it is served"
    TRIES_AGAIN = "access that could not be opened is tried again"
    STOP_IS_NOT_OFF = "stopping leaves access on"


class Change(NamedTuple):
    kind: str = ""
    device: int = 0
    address: str = ""
    stage: int = 0
    leaving: frozenset[int] = frozenset()


NOTHING = Change()


class State(NamedTuple):
    running: bool = True
    saved_address: str = ""
    saved: frozenset[int] = frozenset()
    kept_address: str = ""
    known: frozenset[int] = frozenset()
    listening: str = ""
    failed: bool = False
    network: str = "A"
    port_taken: bool = False
    site_broken: bool = False
    cookies: frozenset[tuple[int, str]] = frozenset()
    leaving: frozenset[int] = frozenset()
    removed: frozenset[int] = frozenset()
    said_off: bool = True
    computer: Change = NOTHING
    device: Change = NOTHING
    retries: bool = False
    connects: int = 0
    restarts: int = 0
    write_failures: int = 0
    network_changes: int = 0
    port_changes: int = 0
    site_changes: int = 0


class Step(NamedTuple):
    label: str
    state: State


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._outside(s)
        if not s.running:
            yield Step("Nightdokk starts", self._started(s))
            return
        if s.restarts:
            stopped = _stopped(s)
            yield Step("Nightdokk crashes", stopped)
            if not self.has(Protection.STOP_IS_NOT_OFF):
                stopped = stopped._replace(saved_address="", saved=frozenset())
            yield Step("Nightdokk is stopped", stopped)
        for actor in ACTORS:
            if getattr(s, actor) == NOTHING:
                yield from self._begins(s, actor)
            else:
                yield from self._goes_on(s, actor)

    def _outside(self, s: State) -> Iterator[Step]:
        if s.network_changes:
            for network in {"", "A", "B"} - {s.network}:
                changed = s._replace(network=network, network_changes=s.network_changes - 1)
                yield Step(f"the network becomes {network or 'missing'}", changed)
        if s.port_changes:
            taken = s._replace(port_taken=not s.port_taken, port_changes=s.port_changes - 1)
            yield Step(f"the usual port is taken: {taken.port_taken}", taken)
        if s.site_changes:
            broken = s._replace(site_broken=not s.site_broken, site_changes=s.site_changes - 1)
            yield Step(f"the site cannot be built: {broken.site_broken}", broken)

    def _started(self, s: State) -> State:
        off = not s.saved_address
        return s._replace(
            running=True,
            kept_address=s.saved_address,
            known=frozenset() if off else s.saved,
            retries=not off,
            said_off=off,
            removed=s.removed | (_devices(s) if off else frozenset()),
        )

    def _free(self, s: State) -> bool:
        busy = any(getattr(s, actor) != NOTHING for actor in ACTORS)
        return not busy or not self.has(Protection.ONE_AT_A_TIME)

    def _begins(self, s: State, actor: str) -> Iterator[Step]:
        if not self._free(s):
            return
        if actor == "computer":
            yield from self._computer(s)
        elif s.connects and s.listening:
            number = s.connects
            change = Change("connect", number, s.listening)
            yield Step(f"{number} connects", s._replace(device=change, connects=s.connects - 1))
        for number in s.known if actor == "device" and s.listening else ():
            yield Step(f"{number} disconnects", _asks(s, actor, Change("one", number), {number}))

    def _computer(self, s: State) -> Iterator[Step]:
        if s.kept_address:
            yield Step("turns off", _asks(s, "computer", Change("off"), _devices(s)))
        if s.known:
            yield Step("removes all", _asks(s, "computer", Change("all"), s.known))
        closed = s.failed or not s.listening
        retries = s.retries and self.has(Protection.TRIES_AGAIN) and closed
        if not s.kept_address or retries or (s.listening and s.listening[0] != s.network):
            yield from self._opens(s)

    def _opens(self, s: State) -> Iterator[Step]:
        address = self._address(s)
        if address:
            moves = address != s.kept_address
            leaving = _devices(s) if moves and self._forgets(s, address) else frozenset[int]()
            change = Change("open", 0, address)
            yield Step(f"opens {address}", _asks(s, "computer", change, leaving))
        elif s.listening and not s.failed:
            yield Step("a link finds no way to open", s._replace(failed=True, retries=True))
        elif not self.has(Protection.ABSENCE_IS_NO_ADDRESS):
            lost = s._replace(known=frozenset(), saved=frozenset())
            yield Step("cannot open and forgets", lost)

    def _forgets(self, s: State, address: str) -> bool:
        return not s.kept_address or address[0] != s.kept_address[0]

    def _address(self, s: State) -> str:
        if not s.network or s.site_broken:
            return ""
        same_place = s.kept_address[:1] == s.network
        if same_place and self.has(Protection.PORT_KEPT):
            port = s.kept_address[1]
            return "" if port == USUAL_PORT and s.port_taken else s.network + port
        return s.network + (OTHER_PORT if s.port_taken else USUAL_PORT)

    def _goes_on(self, s: State, actor: str) -> Iterator[Step]:
        change: Change = getattr(s, actor)
        order = self._order(change)
        if change.stage == len(order):
            yield Step(f"{actor}: {change.kind} is done", s._replace(**{actor: NOTHING}))
            return
        part = order[change.stage]
        after = s._replace(**{actor: change._replace(stage=change.stage + 1)})
        yield Step(f"{actor}: {change.kind} {part}", self._does(after, part, change))
        if part.startswith("save") and s.write_failures:
            failed = s._replace(write_failures=s.write_failures - 1, **{actor: NOTHING})
            yield Step(f"{actor}: {change.kind} cannot {part}", failed)

    def _order(self, change: Change) -> tuple[str, ...]:
        match change.kind:
            case "connect" if self.has(Protection.COOKIE_AFTER_SAVE):
                return ("save", "apply", "report")
            case "connect":
                return ("apply", "report", "save")
            case "open" if self.has(Protection.SAVED_BEFORE_SERVING):
                return ("save", "apply", "listen", "report")
            case "open":
                return ("listen", "save", "apply", "report")
            case _:
                saves = ("save",)
                if change.kind == "off" and not self.has(Protection.ONE_WRITE):
                    saves = ("save the access", "save the devices")
                closes = ("close",) if change.kind == "off" else ()
                if self.has(Protection.SAVED_FIRST):
                    return (*saves, "apply", *closes, "report")
                return ("apply", *closes, "report", *saves)

    def _does(self, s: State, part: str, change: Change) -> State:
        match part:
            case "save the access":
                return s._replace(saved_address="")
            case "save the devices":
                return s._replace(saved=frozenset())
            case "save":
                address, saved = self._changed(s, change, s.saved_address, s.saved)
                return s._replace(saved_address=address, saved=saved)
            case "apply":
                address, known = self._changed(s, change, s.kept_address, s.known)
                return s._replace(kept_address=address, known=known)
            case "listen":
                return s._replace(listening=change.address, failed=False)
            case "close":
                return s._replace(listening="", failed=False)
            case _:
                return _reported(s, change)

    def _changed(
        self, s: State, change: Change, address: str, devices: frozenset[int]
    ) -> tuple[str, frozenset[int]]:
        match change.kind:
            case "connect":
                return address, devices | {change.device}
            case "one":
                return address, devices - {change.device}
            case "all":
                return address, frozenset()
            case "off":
                return "", frozenset()
            case _:
                keeps = change.address == address or not self.has(Protection.NEW_ADDRESS_FORGETS)
                return change.address, devices if keeps else frozenset()


def _devices(s: State) -> frozenset[int]:
    return frozenset(number for number, _ in s.cookies)


def _asks(s: State, actor: str, change: Change, leaving: frozenset[int] | set[int]) -> State:
    said_off = s.said_off and change.kind != "open"
    asked = change._replace(leaving=frozenset(leaving))
    return s._replace(leaving=s.leaving | leaving, said_off=said_off, **{actor: asked})


def _stopped(s: State) -> State:
    return s._replace(
        running=False,
        kept_address="",
        known=frozenset(),
        listening="",
        failed=False,
        computer=NOTHING,
        device=NOTHING,
        retries=False,
        said_off=False,
        restarts=s.restarts - 1,
    )


def _reported(s: State, change: Change) -> State:
    match change.kind:
        case "connect":
            return s._replace(cookies=s.cookies | {(change.device, change.address)})
        case "off":
            return s._replace(removed=s.removed | change.leaving, said_off=True)
        case _:
            return s._replace(removed=s.removed | change.leaving)


def broken_guarantees(s: State) -> Iterator[str]:
    if s.removed & (s.known | (s.saved if s.saved_address else frozenset())):
        yield "a removed device can come back"
    if s.said_off and s.saved_address and s.computer == NOTHING:
        yield "access reported as off comes back after a restart"
    if (_devices(s) - s.leaving) - s.saved:
        yield "a connected device is lost at a restart"
    if any(number in s.known and s.listening[:1] not in ("", at[0]) for number, at in s.cookies):
        yield "a device is let in at another address"
    if s.running and s.computer == s.device == NOTHING and s.known != s.saved:
        yield "the running Nightdokk and the database disagree"


def can_open(model: Model, s: State) -> bool:
    ready = s._replace(network=s.kept_address[:1], port_taken=False, site_broken=False)
    return any(step.label == f"opens {s.kept_address}" for step in model.steps(ready))


def _stays_closed(model: Model, s: State) -> bool:
    waits = s.running and s.kept_address and (s.failed or not s.listening)
    return bool(waits) and s.computer == s.device == NOTHING and not can_open(model, s)


class Explored(NamedTuple):
    states: int
    broken: dict[str, tuple[str, ...]]


def explore(model: Model, start: State) -> Explored:
    reached: dict[State, tuple[State | None, str]] = {start: (None, "start")}
    broken: dict[str, tuple[str, ...]] = {}
    waiting = deque([start])
    while waiting:
        state = waiting.popleft()
        found = list(broken_guarantees(state))
        if _stays_closed(model, state):
            found.append("access that is on stays closed for ever")
        for guarantee in found:
            broken.setdefault(guarantee, _path(reached, state))
        if found:
            continue
        for step in model.steps(state):
            if step.state not in reached:
                reached[step.state] = (state, step.label)
                waiting.append(step.state)
    return Explored(len(reached), broken)


def _path(reached: dict[State, tuple[State | None, str]], state: State) -> tuple[str, ...]:
    labels: list[str] = []
    current: State | None = state
    while current is not None:
        current, label = reached[current]
        labels.append(label)
    return tuple(reversed(labels))
