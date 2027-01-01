from collections import Counter
from collections.abc import Callable, Generator, Iterable
from contextlib import contextmanager
from dataclasses import dataclass, field
from functools import partial
from threading import Semaphore, Thread, current_thread

MOST_STEPS = 1000
BLOCKED_SECONDS = 20

type Failure = tuple[str, int]


class StuckError(BaseException):
    pass


class _AbandonedError(BaseException):
    pass


def _always() -> bool:
    return True


@dataclass
class Worker:
    name: str
    thread: Thread
    go: Semaphore = field(default_factory=lambda: Semaphore(0))
    ready: Callable[[], bool] = _always
    pinned: bool = False
    done: bool = False
    abandoned: bool = False
    failures: int = 0
    error: Exception | StuckError | None = None
    at: str = "begin"
    at_step: str = "begin"


class Turns:
    def __init__(
        self,
        after_step: Callable[[Worker], None],
        *,
        switches: Iterable[int] = (),
        failures: Iterable[Failure] = (),
        crash: int | None = None,
    ) -> None:
        self._after_step = after_step
        self._switches = frozenset(switches)
        self._failures = frozenset(failures)
        self._crash = crash
        self._order: list[Worker] = []
        self._parked = Semaphore(0)
        self._abandoned = False
        self._counted: Counter[str] = Counter()
        self.calls: list[Failure] = []
        self.steps = 0
        self._sleeps = 0
        self.crashed = False
        self.trace: list[str] = []

    def add(self, name: str, action: Callable[[], object], *, next_up: bool = False) -> Worker:
        def run() -> None:
            try:
                self._wait_for_turn(worker)
                action()
            except _AbandonedError:
                worker.abandoned = True
            except (Exception, StuckError) as exc:
                worker.error = exc
            finally:
                worker.done = True
                self._parked.release()

        worker = Worker(name, Thread(target=run, daemon=True))
        if not self._abandoned:
            adder = self._me() if next_up else None
            place = len(self._order) if adder is None else self._order.index(adder) + 1
            self._order.insert(place, worker)
            worker.thread.start()
        return worker

    def _me(self) -> Worker | None:
        return next((one for one in self._order if one.thread is current_thread()), None)

    def _wait_for_turn(self, worker: Worker) -> None:
        worker.go.acquire()
        if self._abandoned:
            raise _AbandonedError

    def pause(self, at: str, ready: Callable[[], bool] = _always) -> None:
        worker = self._me()
        if worker is None or worker.pinned:
            if not ready():
                raise StuckError(f"{at}: nothing can end this wait")
            return
        if self._abandoned:
            raise _AbandonedError
        worker.at, worker.ready = at, ready
        self._parked.release()
        self._wait_for_turn(worker)
        worker.ready = _always

    def sleep(self, seconds: float) -> None:
        if (worker := self._me()) is not None:
            self._to_the_back(worker)
        self._sleeps += 1
        if self._sleeps > MOST_STEPS:
            raise StuckError(f"Slept {MOST_STEPS} times")
        self.pause("sleep")

    def fails(self, at: str) -> bool:
        worker = self._me()
        if worker is None:
            return False
        self._counted[at] += 1
        call = at, self._counted[at]
        self.calls.append(call)
        if call not in self._failures:
            return False
        worker.failures += 1
        self.trace.append(f"{worker.name}: {at} fails")
        return True

    @contextmanager
    def pinned(self) -> Generator[None]:
        worker = self._me()
        if worker is None or worker.pinned:
            yield
            return
        worker.pinned = True
        try:
            yield
        finally:
            worker.pinned = False

    def _to_the_back(self, worker: Worker) -> None:
        self._order.append(self._order.pop(self._order.index(worker)))

    def run(self) -> None:
        try:
            while alive := [worker for worker in self._order if not worker.done]:
                if self.steps == self._crash:
                    self.crashed = True
                    self.trace.append("crash")
                    return
                worker = next((one for one in alive if one.ready()), None)
                if worker is None:
                    raise StuckError(f"All wait: {[(one.name, one.at) for one in alive]}")
                if self.steps == MOST_STEPS:
                    raise StuckError(f"Still busy after {MOST_STEPS} steps")
                self._step(worker)
        finally:
            self._abandon()

    def _step(self, worker: Worker) -> None:
        self.steps += 1
        worker.at_step = worker.at
        self.trace.append(f"{worker.name}: {worker.at}")
        worker.go.release()
        if not self._parked.acquire(timeout=BLOCKED_SECONDS):
            raise StuckError(f"{worker.name} is blocked after {worker.at}")
        self._after_step(worker)
        if self.steps in self._switches:
            self._to_the_back(worker)

    def _abandon(self) -> None:
        self._abandoned = True
        for worker in self._order:
            if not worker.done:
                worker.go.release()
        blocked = [one.name for one in self._order if not self._ends(one)]
        self._order.clear()
        if blocked:
            raise StuckError(f"Blocked for ever: {blocked}")

    def _ends(self, worker: Worker) -> bool:
        worker.thread.join(BLOCKED_SECONDS)
        return not worker.thread.is_alive()


class TurnCondition:
    def __init__(self, turns: Turns) -> None:
        self._turns = turns
        self._news = 0
        self._depth = 0

    def __enter__(self) -> None:
        if self._depth == 0:
            self._turns.pause("lock")
        self._depth += 1

    def __exit__(self, *_: object) -> None:
        self._depth -= 1

    def _heard_after(self, seen: int) -> bool:
        return self._news > seen

    def _released(self, wait: Callable[[], None]) -> None:
        depth, self._depth = self._depth, 0
        try:
            wait()
        finally:
            self._depth = depth

    def notify_all(self) -> None:
        self._news += 1

    def wait_for(self, ready: Callable[[], bool], timeout: float | None = None) -> bool:
        while not ready():
            if timeout is not None and self._turns.fails("wait"):
                self._released(partial(self._turns.sleep, timeout))
                return ready()
            news = partial(self._heard_after, self._news)
            self._released(partial(self._turns.pause, "wait", news))
        return True


class TurnLock:
    def __init__(self, turns: Turns) -> None:
        self._turns = turns
        self._held = False

    def __enter__(self) -> None:
        self._turns.pause("lock", lambda: not self._held)
        self._held = True

    def __exit__(self, *_: object) -> None:
        self._held = False
