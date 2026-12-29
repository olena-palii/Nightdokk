from collections import deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import Literal, NamedTuple

type Thing = Literal["network", "proxy", "agent"]

CREATED: tuple[Thing, ...] = ("network", "proxy", "agent")
REMOVED: tuple[Thing, ...] = ("proxy", "agent", "network")
REMOVED_AFTER_USE: tuple[Thing, ...] = ("agent", "proxy", "network")


class Protection(StrEnum):
    SWEEP = "networks and proxies are looked for by their own label"
    NETWORKS_LISTED = "networks are looked for too, not only proxies"
    LAUNCH_NOTED = "a launch is noted before it creates anything"
    LAUNCHES_READ_LATER = "the launches are read after the networks are listed"
    AGENTS_LISTED_LAST = "the agents are listed after the launches are read"
    USE_NOTED = "a check notes its container until it is removed"
    USES_READ_LATER = "the noted checks are read after the containers are listed"


class State(NamedTuple):
    owner: str = "before"
    todo: tuple[Thing, ...] = ()
    exists: frozenset[Thing] = frozenset()
    late: frozenset[Thing] = frozenset()
    sweep: str = "idle"
    sweep_todo: tuple[Thing, ...] = ()
    cleanup: str = "idle"
    cleanup_todo: tuple[Thing, ...] = ()
    failures: int = 0
    restarts: int = 0
    taken: bool = False

    def needs(self) -> bool:
        return self.owner in {"launch", "start", "use"}

    def under_way(self) -> bool:
        return self.owner in {"launch", "start", "undo"}

    def in_use(self) -> bool:
        return self.under_way() or self.owner in {"use", "remove"}


class Step(NamedTuple):
    label: str
    state: State


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def owns(self, s: State) -> Iterator[Step]:
        match s.owner:
            case "before":
                yield Step("a launch begins", s._replace(owner="launch", todo=CREATED))
            case "launch":
                yield from self._creates(s)
            case "start":
                yield Step("the agent starts", s._replace(owner="use"))
                if s.failures:
                    undo = s._replace(owner="undo", todo=REMOVED, failures=s.failures - 1)
                    yield Step("the start fails or takes too long", undo)
            case "use":
                yield Step("the check ends", s._replace(owner="remove", todo=REMOVED_AFTER_USE))
            case "undo" | "remove":
                yield from self._removes(s, s.owner, "todo", s._replace(owner="over", todo=()))
            case _:
                return

    def _creates(self, s: State) -> Iterator[Step]:
        thing, *rest = s.todo
        created = s._replace(exists=s.exists | {thing}, todo=tuple(rest))
        yield Step(f"the {thing} is created", created if rest else created._replace(owner="start"))
        if s.failures:
            undo = s._replace(owner="undo", todo=REMOVED, failures=s.failures - 1)
            yield Step(f"the {thing} is not created", undo)
            unknown = undo._replace(exists=created.exists)
            yield Step(f"the {thing} is created, but Podman reports a failure", unknown)
            yield Step(f"the {thing} takes too long", undo._replace(late=s.late | {thing}))

    def _removes(self, s: State, who: str, field: str, over: State) -> Iterator[Step]:
        thing, *rest = getattr(s, field)
        in_the_way = thing == "network" and s.exists & {"proxy", "agent"}
        if in_the_way:
            yield Step(f"{who} cannot remove the network yet", over)
            return
        taken = s.taken or (s.needs() and who in {"sweep", "cleanup"} and thing in s.exists)
        gone = {"exists": s.exists - {thing}, "taken": taken}
        done = s._replace(**{field: tuple(rest)}) if rest else over
        yield Step(f"{who} removes the {thing}", done._replace(**gone))
        if s.failures:
            fewer = over._replace(failures=s.failures - 1)
            yield Step(f"{who} cannot remove the {thing}", fewer)
            label = f"{who} removes the {thing}, but Podman reports a failure"
            yield Step(label, fewer._replace(**gone))

    def finishes_late(self, s: State) -> Iterator[Step]:
        for thing in s.late:
            came = s._replace(late=s.late - {thing}, exists=s.exists | {thing})
            yield Step(f"the {thing} is created late", came)

    def noted_launch(self, s: State) -> bool:
        return self.has(Protection.LAUNCH_NOTED) and s.under_way()

    def sweeps(self, s: State) -> Iterator[Step]:
        idle = s._replace(sweep="idle", sweep_todo=())
        found = s.exists & (
            {"network", "proxy"} if self.has(Protection.NETWORKS_LISTED) else {"proxy"}
        )
        match s.sweep:
            case "idle":
                yield from self._begins_sweep(s, found=bool(found))
            case "list":
                listed = s._replace(sweep="agents") if found else idle
                yield Step("the sweep lists the networks", listed)
            case "launches":
                after = "agents" if self.has(Protection.AGENTS_LISTED_LAST) else "remove"
                unknown = s._replace(sweep=after, sweep_todo=REMOVED if after == "remove" else ())
                yield Step(
                    "the sweep reads the launches", idle if self.noted_launch(s) else unknown
                )
            case "agents":
                orphan = s._replace(sweep="remove", sweep_todo=REMOVED)
                yield Step("the sweep lists the agents", idle if "agent" in s.exists else orphan)
            case _:
                yield from self._removes(s, "sweep", "sweep_todo", idle)

    def _begins_sweep(self, s: State, *, found: bool) -> Iterator[Step]:
        if not self.has(Protection.SWEEP):
            return
        if not self.has(Protection.LAUNCHES_READ_LATER):
            if not self.noted_launch(s):
                yield Step("the sweep reads the launches", s._replace(sweep="list"))
        elif found and not self.has(Protection.AGENTS_LISTED_LAST):
            if "agent" not in s.exists:
                yield Step("the sweep lists everything", s._replace(sweep="launches"))
        elif found:
            yield Step("the sweep lists the networks", s._replace(sweep="launches"))

    def cleans(self, s: State) -> Iterator[Step]:
        idle = s._replace(cleanup="idle", cleanup_todo=())
        noted = self.has(Protection.USE_NOTED) and s.in_use()
        later = self.has(Protection.USES_READ_LATER)
        discard = s._replace(cleanup="discard", cleanup_todo=REMOVED)
        match s.cleanup:
            case "idle":
                if later and "agent" in s.exists:
                    yield Step("the cleanup lists the containers", s._replace(cleanup="look"))
                elif not later and not noted:
                    yield Step("the cleanup reads the checks", s._replace(cleanup="look"))
            case "look" if later:
                yield Step("the cleanup reads the checks", idle if noted else discard)
            case "look":
                found = discard if "agent" in s.exists else idle
                yield Step("the cleanup lists the containers", found)
            case _:
                yield from self._removes(s, "cleanup", "cleanup_todo", idle)

    def restarts(self, s: State) -> Iterator[Step]:
        if not s.restarts:
            return
        lost = s._replace(
            owner="before" if s.owner == "before" else "over",
            todo=(),
            sweep="idle",
            sweep_todo=(),
            cleanup="idle",
            cleanup_todo=(),
            restarts=s.restarts - 1,
        )
        yield Step("Nightdokk restarts", lost)
        if s.owner == "launch":
            late = lost._replace(late=s.late | {s.todo[0]})
            yield Step("Nightdokk restarts, and Podman goes on", late)

    def steps(self, s: State) -> Iterator[Step]:
        yield from self.owns(s)
        yield from self.finishes_late(s)
        yield from self.sweeps(s)
        yield from self.cleans(s)
        yield from self.restarts(s)


def _clean(s: State) -> bool:
    return s.owner == "over" and not s.exists and not s.late


class Explored(NamedTuple):
    states: int
    broken: dict[str, list[str]]


def explore(model: Model, start: State) -> Explored:
    came_from: dict[State, tuple[State, str] | None] = {start: None}
    before: dict[State, list[State]] = {start: []}
    queue = deque([start])
    broken: dict[str, list[str]] = {}
    while queue:
        state = queue.popleft()
        if state.taken:
            broken.setdefault("nothing that is needed is removed", _path(came_from, state))
        for step in model.steps(state):
            if step.state not in came_from:
                came_from[step.state] = (state, step.label)
                before[step.state] = []
                queue.append(step.state)
            before[step.state].append(state)
    for state in came_from.keys() - _lead_to_clean(before):
        path = _path(came_from, state)
        known = broken.get("nothing stays for ever")
        if known is None or len(path) < len(known):
            broken["nothing stays for ever"] = path
    return Explored(len(came_from), broken)


def _lead_to_clean(before: dict[State, list[State]]) -> set[State]:
    reached = {state for state in before if _clean(state)}
    queue = deque(reached)
    while queue:
        for earlier in before[queue.popleft()]:
            if earlier not in reached:
                reached.add(earlier)
                queue.append(earlier)
    return reached


def _path(came_from: dict[State, tuple[State, str] | None], state: State) -> list[str]:
    labels: list[str] = []
    while (previous := came_from[state]) is not None:
        state, label = previous
        labels.append(label)
    return labels[::-1]
