from collections.abc import Iterator
from dataclasses import dataclass
from enum import StrEnum
from typing import NamedTuple

from every_order import Guarantees, Step

ENDED = frozenset({"cancelled", "done"})
FOREIGN = 9


class Protection(StrEnum):
    READS_FIRST = "it reads the pull request before every try"
    NAMES_THE_COMMIT = "the request names the approved commit"
    CANCEL_IS_ONE_STEP = "a cancel ends the approval and the run in one step, unless it was sent"
    MARKS_BEFORE_SENDING = "an approval is marked as sent before the request leaves"
    ENDS_WITH_THE_ROUND = "an approval ends when the work goes back"
    GIVES_WAY = "an approval that may not be sent any more is no longer on its way"
    TRIES_AGAIN = "a merge without an answer is tried again"


class State(NamedTuple):
    run: str = "ready"
    commit: int = 1
    round: int = 1
    approval: str = "none"
    approved_commit: int = 0
    approved_round: int = 0
    saved: str = "open"
    github: str = "open"
    head: int = 1
    merged_by_us: bool = False
    merged_other_commit: bool = False
    merged_later_round: bool = False
    cancel_was_accepted: bool = False
    merged_after_cancel: bool = False
    requests_after_merge: int = 0
    problem: str = "none"
    may_have_problem: bool = True
    comment: bool = False
    may_have_comment: bool = True
    seen: str = "none"
    presses: int = 2
    cancels: int = 1
    owner_acts: int = 1
    failures: int = 0
    restarts: int = 0


@dataclass(frozen=True)
class Model:
    without: Protection | None = None

    def has(self, protection: Protection) -> bool:
        return protection is not self.without

    def steps(self, s: State) -> Iterator[Step[State]]:
        yield from self._owner(s)
        yield from self.by_itself(s)
        if s.may_have_problem and s.github == "open":
            yield Step("GitHub finds a problem", s._replace(problem="new", may_have_problem=False))
        if s.may_have_comment and s.run == "ready" and s.github == "open":
            commented = s._replace(comment=True, may_have_comment=False)
            yield Step("somebody writes a comment", commented)
        if s.restarts:
            yield Step("Nightdokk restarts", s._replace(seen="none", restarts=s.restarts - 1))

    def _owner(self, s: State) -> Iterator[Step[State]]:
        may_press = s.run in {"ready", "cancelling"} and s.saved == "open"
        may_press = may_press and s.problem != "known" and not s.comment
        if s.presses and may_press and s.approval in {"none", "refused"}:
            pressed = s._replace(
                approval="wanted",
                approved_commit=s.commit,
                approved_round=s.round,
                presses=s.presses - 1,
            )
            yield Step("you press Approve & merge", pressed)
        if s.cancels and s.run not in ENDED | {"cancelling"}:
            yield from self._cancel(s._replace(cancels=s.cancels - 1))
        if s.owner_acts and s.github == "open":
            acted = s._replace(owner_acts=0)
            yield Step("you merge by hand", acted._replace(github="merged"))
            yield Step("you close it by hand", acted._replace(github="closed"))
            yield Step("somebody pushes a commit", acted._replace(head=FOREIGN))

    def _cancel(self, s: State) -> Iterator[Step[State]]:
        if s.approval == "sending":
            yield Step("a cancel is refused", s)
        elif self.has(Protection.CANCEL_IS_ONE_STEP):
            over = s._replace(run="cancelled", approval="none", cancel_was_accepted=True)
            yield Step("you cancel", over)
        else:
            yield Step("a cancel ends the approval", s._replace(approval="none", run="cancelling"))

    def by_itself(self, s: State) -> Iterator[Step[State]]:
        if s.run == "cancelling":
            over = s._replace(run="cancelled", cancel_was_accepted=True)
            yield Step("the cancel is saved", over)
        if s.run == "cancelled" and s.github == "open":
            yield Step("the pull request is closed", s._replace(github="closed"))
        if s.run not in ENDED and s.saved == "open" and s.github != "open":
            yield Step("the reader sees how it ended", s._replace(saved=s.github))
        if s.run not in ENDED and s.saved != "open":
            over = "done" if s.saved == "merged" else "cancelled"
            yield Step("the run follows its pull request", s._replace(run=over))
        if s.problem == "new" and s.run == "ready" and s.github == "open":
            yield Step("the reader sees the problem", s._replace(problem="known"))
        yield from self._work(s)
        yield from self._merger(s)

    def _work(self, s: State) -> Iterator[Step[State]]:
        has_work = s.problem == "known" or s.comment
        if has_work and s.run == "ready" and s.approval != "sending":
            back = s._replace(run="working")
            if self.has(Protection.ENDS_WITH_THE_ROUND):
                back = back._replace(approval="none")
            yield Step("the work goes back", back)
        if s.run == "working":
            done = s._replace(run="ready", problem="none", comment=False, round=s.round + 1)
            yield Step("the agent only answers", done)
            if s.head == s.commit:
                pushed = done._replace(commit=s.commit + 1, head=s.commit + 1)
                yield Step("the agent hands over a commit", pushed)

    def _merger(self, s: State) -> Iterator[Step[State]]:
        if s.seen in {"marked", "answered"}:
            yield from self._send(s)
            return
        is_listed = (
            s.approval in {"wanted", "sending"}
            and s.run in {"ready", "cancelling"}
            and s.saved == "open"
            and s.approved_commit == s.commit
        )
        for_ever = s.comment and s.approval == "sending" and s.problem == "none"
        if for_ever and s.github == "open" and not self.has(Protection.GIVES_WAY):
            return
        if s.seen != "none":
            yield from self._decide(s, is_listed=is_listed)
        elif is_listed and not self.has(Protection.READS_FIRST):
            yield Step("it does not read", s._replace(seen="open"))
        elif is_listed:
            bad = s.github == "open" and (s.problem != "none" or s.head != s.commit)
            yield Step("it reads the pull request", s._replace(seen="bad" if bad else s.github))

    def _decide(self, s: State, *, is_listed: bool) -> Iterator[Step[State]]:
        idle = s._replace(seen="none")
        if s.seen in {"merged", "closed"}:
            yield Step("it saves how it ended", idle._replace(saved=s.seen))
        elif s.seen == "bad":
            known = "known" if s.problem != "none" else s.problem
            dropped = idle._replace(approval="none", problem=known)
            yield Step("the approval ends", dropped)
        elif not is_listed:
            yield Step("the approval is gone", idle)
        elif s.comment:
            yield Step("the approval may not be sent any more", idle._replace(approval="wanted"))
        elif self.has(Protection.MARKS_BEFORE_SENDING):
            yield Step("it marks the approval", s._replace(approval="sending", seen="marked"))
        else:
            yield Step("it marks nothing", s._replace(seen="marked"))

    def _send(self, s: State) -> Iterator[Step[State]]:
        if s.seen == "answered":
            merged = s._replace(seen="none", saved="merged", approval="merged")
            yield Step("it saves the merge", merged)
            return
        again = s.approval if self.has(Protection.TRIES_AGAIN) else "stuck"
        if s.failures:
            failed = s._replace(seen="none", failures=s.failures - 1, approval=again)
            yield Step("the request does not arrive", failed)
        if s.github == "merged":
            yield Step(
                "a second request arrives",
                s._replace(seen="none", requests_after_merge=1),
            )
            return
        fits = s.head == s.approved_commit or not self.has(Protection.NAMES_THE_COMMIT)
        if s.github != "open" or not fits:
            yield Step("GitHub refuses", s._replace(seen="none", approval="refused"))
            return
        merged = s._replace(
            github="merged",
            merged_by_us=True,
            merged_other_commit=s.head != s.approved_commit,
            merged_later_round=s.round != s.approved_round,
            merged_after_cancel=s.cancel_was_accepted,
        )
        yield Step("GitHub merges", merged._replace(seen="answered"))
        if s.failures:
            lost = merged._replace(seen="none", failures=s.failures - 1, approval=again)
            yield Step("GitHub merges, and the answer is lost", lost)


def broken_guarantees(s: State) -> Iterator[str]:
    if s.merged_other_commit:
        yield "a commit was merged that you did not approve"
    if s.merged_later_round:
        yield "an approval merged the work of a later round"
    if s.merged_after_cancel:
        yield "a pull request was merged after its run was cancelled"
    if s.requests_after_merge and s.merged_by_us:
        yield "a merge was sent twice"


def broken_when_nothing_moves(s: State) -> Iterator[str]:
    if s.run == "ready" and s.approval in {"wanted", "sending", "stuck"}:
        yield "an approval waits for ever"
    if s.github == "merged" and s.run not in ENDED:
        yield "a run does not notice its merge"


GUARANTEES = Guarantees(broken_guarantees, broken_when_nothing_moves)
