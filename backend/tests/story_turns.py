from collections.abc import Callable
from functools import partial
from threading import current_thread
from types import TracebackType

from demo.fakes import FakeClock
from turns import StuckError, Turns, Worker


class StoryTurns(Turns):
    def __init__(self, clock: FakeClock) -> None:
        super().__init__(lambda _: None)
        self._clock = clock

    def sleep(self, seconds: float) -> None:
        until = self._clock.now().timestamp() + seconds
        self.pause("sleep", lambda: self._clock.now().timestamp() >= until)

    def settle(self, *, in_turns: bool = False) -> None:
        self.steps = 0
        while worker := next((one for one in self._order if not one.done and one.ready()), None):
            self._step(worker)
            if in_turns:
                self._to_the_back(worker)
            if worker.error is not None:
                raise worker.error
        self._order = [worker for worker in self._order if not worker.done]

    def _step(self, worker: Worker) -> None:
        if self.steps == 10_000:
            raise StuckError(f"{worker.name} never becomes quiet, last at {worker.at}")
        super()._step(worker)

    def is_busy(self, name: str) -> bool:
        return any(worker.name == name for worker in self._order)

    def end(self) -> None:
        self._abandon()


class StoryLock:
    def __init__(self, turns: StoryTurns) -> None:
        self._turns = turns
        self._holder: object = None
        self._depth = 0

    def _is_free(self) -> bool:
        return self._depth == 0

    def __enter__(self) -> None:
        if self._holder is not current_thread():
            self._turns.pause("lock", self._is_free)
            self._holder = current_thread()
        self._depth += 1

    def __exit__(
        self,
        kind: type[BaseException] | None,
        error: BaseException | None,
        trace: TracebackType | None,
    ) -> None:
        self._depth -= 1
        if self._depth == 0:
            self._holder = None


def spawned_by(turns: StoryTurns) -> Callable[[Callable[[], None]], None]:
    def spawn(job: Callable[[], None]) -> None:
        turns.add("spawned", partial(job))

    return spawn
