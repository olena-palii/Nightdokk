from collections import defaultdict, deque
from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

MAX_RETURNS = 2
OVER = frozenset({"completed", "failed", "cancelled"})
ENDED = frozenset({"completed", "failed"})


class Protection(StrEnum):
    COUNTS_TOGETHER = "the return is saved together with the session that works again"
    WAITS_FOR_OTHERS = "a round starts only when no container of its session works"
    STOPS_OTHERS_FIRST = "a branch is fetched only after every container of its session stopped"
    WAITS_FOR_THE_LEFTOVER = "a fetch waits for a leftover container that does not stop"
    WAITS_AFTER_A_FAILED_SAVE = "the run does not fail while its new container still works"
    TRIES_AGAIN = "a container that did not stop is stopped later"
    FORGETS_THE_RESULT = "the old result is removed when the session works again"
    FORGETS_IT_FIRST = "that happens before the new container starts"
    KEEPS_A_REFUSAL = "a refused fetch stays until the session works again"
    LOOKS_AGAIN = "the fetch looks again whether the session is still over"
    REPLACES_ONCE = "a new agent starts only for the session that took the last return"
    REMEMBERS_THE_NEW_AGENT = "a return remembers that a new agent already took it over"
    REPLACES_ONCE_EACH_TIME = "that holds for every return, not only for the first"
    SENDS_THE_WORK_BACK = "a red verdict starts the next round"
    COUNTS_NO_REPLACEMENT = "a new agent in place of a lost one is no new return"


class State(NamedTuple):
    run: str = "running"
    session: str = "running"
    works: bool = True
    strays: int = 0
    is_fetched: bool = False
    is_refused: bool = False
    has_new_commits: bool = False
    has_a_refused_fix: bool = False
    took_its_fix_back: bool = False
    verdict: str = "none"
    is_lost: bool = False
    is_silent: bool = False
    took_the_return: bool = False
    finished_rounds: int = 0
    returns: int = 0
    new_agents_of_this_return: int = 0
    tick: str = "idle"
    fetcher: str = "idle"
    was_stopped_by_a_fetch: bool = False
    losses: int = 0
    silences: int = 0
    save_failures: int = 0
    start_failures: int = 0
    restarts: int = 0


class Step(NamedTuple):
    label: str
    state: State
    comes_by_itself: bool = True


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step]:
        yield from self._leftover(s)
        yield from self._agent(s)
        yield from self._fetches(s)
        yield from self._results(s)
        if s.tick == "idle" and s.run == "running":
            yield from self._decides(s)
            leftover = s._replace(run="cancelled", works=False, strays=s.works + s.strays)
            yield Step("you cancel the run", leftover, comes_by_itself=False)
        if s.tick == "idle" and s.strays and self.has(Protection.TRIES_AGAIN):
            yield Step("the cleanup stops the leftover", s._replace(strays=0))
        yield from self._starts_a_round(s)
        yield from self._saves_the_round(s)
        yield from self._replaces(s)
        if s.restarts:
            yield from self._restarts(s)

    def _restarts(self, s: State) -> Iterator[Step]:
        calm = s._replace(tick="idle", fetcher="idle", restarts=s.restarts - 1)
        lost = s.session == "provisioning"
        if lost and s.strays:
            found = calm._replace(session="running", works=True, strays=s.strays - 1)
            yield Step("a restart finds the new agent at work", found, comes_by_itself=False)
            return
        if lost:
            calm = calm._replace(session="failed")
        yield Step("Nightdokk restarts", calm._replace(strays=0), comes_by_itself=False)
        if s.strays:
            label = "Nightdokk restarts, and a leftover container does not stop"
            yield Step(label, calm, comes_by_itself=False)

    def _leftover(self, s: State) -> Iterator[Step]:
        if s.strays and not s.has_new_commits:
            committed = s._replace(has_new_commits=True)
            yield Step("the agent in the leftover commits", committed, comes_by_itself=False)
        if s.strays and s.has_a_refused_fix:
            rewritten = s._replace(
                has_new_commits=False, has_a_refused_fix=False, took_its_fix_back=True
            )
            label = "the agent in the leftover takes the refused fix back to rewrite it"
            yield Step(label, rewritten, comes_by_itself=False)

    def _agent(self, s: State) -> Iterator[Step]:
        if not s.works:
            return
        done = s._replace(works=False, has_new_commits=True)
        finished = done._replace(
            session="completed",
            finished_rounds=s.finished_rounds + 1,
            has_a_refused_fix=False,
            took_its_fix_back=False,
        )
        yield Step("the agent finishes its round", finished)
        if s.silences and not s.took_the_return:
            silent = finished._replace(is_silent=True, silences=s.silences - 1)
            yield Step("it finishes, and its provider never reported a conversation", silent)
        yield Step("the agent fails", done._replace(session="failed"))
        if s.losses:
            lost = done._replace(session="failed", is_lost=True, losses=s.losses - 1)
            yield Step("the conversation turns out to be lost", lost)

    def _fetches(self, s: State) -> Iterator[Step]:
        if s.fetcher == "idle" and _waits_for_a_fetch(s):
            yield Step("the fetch lists the session", s._replace(fetcher="listed"))
        idle = s._replace(fetcher="idle")
        if s.fetcher == "fetched":
            saved = idle._replace(is_fetched=True) if _waits_for_a_fetch(s) else idle
            yield Step("the result of the fetch is saved", saved)
        if s.fetcher != "listed" or s.tick == "save":
            return
        if _waits_for_a_fetch(s):
            yield Step("the branch is fetched", self._fetched(s)._replace(fetcher="fetched"))
            if s.has_new_commits:
                yield Step("the branch is refused", self._refused(s)._replace(fetcher="idle"))
        elif s.works and not s.is_fetched and not self.has(Protection.LOOKS_AGAIN):
            stopped = idle._replace(works=False, was_stopped_by_a_fetch=True)
            yield Step("the fetch meets a working session", stopped)
        else:
            yield Step("the fetch finds nothing to do", idle)

    def _fetched(self, s: State) -> State:
        strays = 0 if self.has(Protection.STOPS_OTHERS_FIRST) else s.strays
        verdict = "none" if s.has_new_commits else s.verdict
        return s._replace(strays=strays, has_new_commits=False, verdict=verdict)

    def _refused(self, s: State) -> State:
        stopped = self._fetched(s)
        return stopped._replace(
            is_fetched=True,
            is_refused=True,
            has_new_commits=True,
            has_a_refused_fix=s.session == "completed",
            verdict="red",
        )

    def _results(self, s: State) -> Iterator[Step]:
        may_fetch = s.tick == "idle" and s.run == "running" and s.fetcher != "fetched"
        if _waits_for_a_fetch(s) and may_fetch:
            fetched = self._fetched(s)._replace(is_fetched=True)
            yield Step("the tick fetches the branch itself", fetched)
            if s.strays and not self.has(Protection.WAITS_FOR_THE_LEFTOVER):
                yield Step("the leftover does not stop, so the run fails", s._replace(run="failed"))
            if s.has_new_commits:
                yield Step("the tick fetches the branch, which is refused", self._refused(s))
        if s.is_fetched and s.session == "completed" and s.verdict == "none":
            yield Step("the checks fail", s._replace(verdict="red"))
            yield Step("the checks pass", s._replace(verdict="green"))

    def _decides(self, s: State) -> Iterator[Step]:
        if not s.is_fetched:
            return
        if s.session == "failed":
            later = s.returns > 1 and not self.has(Protection.REPLACES_ONCE_EACH_TIME)
            may_replace = s.took_the_return or later or not self.has(Protection.REPLACES_ONCE)
            if s.is_lost and may_replace:
                yield Step("the tick wants a new agent", s._replace(tick="replace"))
            else:
                yield Step("the tick fails the run", s._replace(run="failed"))
        elif s.verdict == "green":
            yield Step("the tick completes the run", s._replace(run="completed"))
        elif s.verdict == "red" and s.returns >= MAX_RETURNS:
            yield Step("the rounds are used up", s._replace(run="failed"))
        elif s.verdict == "red" and self.has(Protection.SENDS_THE_WORK_BACK):
            yield Step("the tick sends the work back", s._replace(tick="count"))

    def _starts_a_round(self, s: State) -> Iterator[Step]:
        if s.tick == "count":
            returns = s.returns + (not self.has(Protection.COUNTS_TOGETHER))
            yield Step("the move begins", s._replace(tick="start", returns=returns))
        if s.tick == "start" and s.is_silent:
            returns = s.returns + self.has(Protection.COUNTS_TOGETHER)
            forgets = not self.has(Protection.REMEMBERS_THE_NEW_AGENT)
            taken = _with_a_new_agent(s)._replace(
                returns=returns, took_the_return=forgets, new_agents_of_this_return=1
            )
            yield Step("the new session is saved with the return", taken)
        elif s.tick == "start":
            if s.strays and self.has(Protection.WAITS_FOR_OTHERS):
                yield Step("the round waits for the leftover", s._replace(tick="idle"))
                return
            yield from self._starts_a_container(s)
            if s.start_failures:
                fewer = s.start_failures - 1
                waits = s._replace(tick="idle", start_failures=fewer)
                yield Step("Podman does not answer", waits)

    def _starts_a_container(self, s: State) -> Iterator[Step]:
        forgets_first = self.has(Protection.FORGETS_IT_FIRST)
        forgets = forgets_first and self.has(Protection.FORGETS_THE_RESULT)
        refused = s.is_refused and self.has(Protection.KEEPS_A_REFUSAL)
        kept = s.is_fetched and (refused or not forgets)
        started = s._replace(
            strays=s.strays + 1, tick="save", is_fetched=kept, is_refused=kept and s.is_refused
        )
        yield Step("a container starts", started)
        if s.save_failures and forgets:
            nothing = s._replace(tick="idle", save_failures=s.save_failures - 1)
            yield Step("the old result cannot be removed, so nothing starts", nothing)

    def _saves_the_round(self, s: State) -> Iterator[Step]:
        if s.tick != "save":
            return
        clean = self.has(Protection.FORGETS_THE_RESULT)
        saved = s._replace(
            tick="idle",
            session="running",
            works=True,
            strays=s.strays - 1,
            returns=s.returns + self.has(Protection.COUNTS_TOGETHER),
            took_the_return=True,
            new_agents_of_this_return=0,
            is_fetched=s.is_fetched and not clean,
            is_refused=s.is_refused and not clean,
            verdict="none" if clean else s.verdict,
        )
        yield Step("the session works again", saved)
        if s.save_failures:
            fewer = s.save_failures - 1
            failed = s._replace(strays=s.strays - 1, tick="idle", save_failures=fewer)
            yield Step("it is not saved, and its container stops", failed)
            left = failed._replace(strays=s.strays)
            yield Step("it is not saved, and its container does not stop", left)
            if not self.has(Protection.WAITS_AFTER_A_FAILED_SAVE):
                yield Step("that fails the run", left._replace(run="failed"))

    def _replaces(self, s: State) -> Iterator[Step]:
        if s.tick == "replace":
            counted = not self.has(Protection.COUNTS_NO_REPLACEMENT)
            created = _with_a_new_agent(s)._replace(returns=s.returns + counted)
            yield Step("the new session is saved", created)
        if s.tick == "start the new agent":
            yield Step("its container starts", s._replace(strays=s.strays + 1, tick="save it"))
        if s.tick == "save it":
            saved = s._replace(session="running", works=True, strays=s.strays - 1, tick="idle")
            yield Step("the new agent works", saved)


def _with_a_new_agent(s: State) -> State:
    return s._replace(
        session="provisioning",
        is_fetched=False,
        is_refused=False,
        has_a_refused_fix=False,
        took_its_fix_back=False,
        verdict="none",
        is_lost=False,
        is_silent=False,
        took_the_return=False,
        new_agents_of_this_return=s.new_agents_of_this_return + 1,
        tick="start the new agent",
    )


def _waits_for_a_fetch(s: State) -> bool:
    return s.session in ENDED and not s.is_fetched


def broken_guarantees(s: State) -> Iterator[str]:
    if s.works + s.strays > 1:
        yield "two work agents of a run work at the same time"
    if s.returns > s.finished_rounds:
        yield "a return is counted that no finished round caused"
    if s.was_stopped_by_a_fetch:
        yield "a fetch of the last round stopped the agent of this one"
    if s.is_fetched and s.has_new_commits and not s.is_refused:
        yield "commits count as fetched, but are only in the clone"
    accepted = s.is_fetched and not s.is_refused and s.session == "completed"
    if accepted and s.took_its_fix_back:
        yield "an old answer is sent for a fix that was taken back"
    if s.new_agents_of_this_return > 1:
        yield "one return starts two new agents"
    still_works = s.strays and s.run != "cancelled"
    if s.run in OVER and (s.works or still_works):
        yield "an agent works for a run that is over"


def never_ends(s: State) -> str:
    if s.run in OVER:
        return "a leftover container works for ever"
    return "a run waits for ever"


def _can_end(ends: set[State], comes_from: dict[State, set[State]]) -> set[State]:
    found, waiting = set(ends), deque(ends)
    while waiting:
        for before in comes_from[waiting.popleft()] - found:
            found.add(before)
            waiting.append(before)
    return found


class Explored(NamedTuple):
    states: int
    broken: set[str]


def explore(model: Model, start: State) -> Explored:
    seen, waiting, broken = {start}, deque([start]), set[str]()
    ends, comes_from = set[State](), defaultdict[State, set[State]](set)
    while waiting:
        state = waiting.popleft()
        found = set(broken_guarantees(state))
        broken |= found
        if found or (state.run in OVER and not state.strays):
            ends.add(state)
        if found:
            continue
        for step in model.steps(state):
            if step.comes_by_itself:
                comes_from[step.state].add(state)
            if step.state not in seen:
                seen.add(step.state)
                waiting.append(step.state)
    broken |= {never_ends(state) for state in seen - _can_end(ends, comes_from)}
    return Explored(len(seen), broken)
