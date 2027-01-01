from collections.abc import Generator
from contextlib import contextmanager
from threading import Condition, local
from time import monotonic


class StoppingError(Exception):
    def __init__(self) -> None:
        super().__init__("Nightdokk is stopping, so no session can start")


class SessionIsClosingError(RuntimeError):
    def __init__(self) -> None:
        super().__init__("The session is being closed")


class _Depth(local):
    value = 0


class StartGate:
    def __init__(self) -> None:
        self._condition = Condition()
        self._starting = 0
        self._deadline: float | None = None
        self._depth = _Depth()

    @property
    def stopping(self) -> bool:
        return self._deadline is not None

    @contextmanager
    def starting(self) -> Generator[None]:
        depth = self._depth.value
        with self._condition:
            if self._deadline is not None and depth == 0:
                raise StoppingError
            self._starting += 1
        self._depth.value = depth + 1
        try:
            yield
        finally:
            self._depth.value = depth
            with self._condition:
                self._starting -= 1
                self._condition.notify_all()

    def stop(self, seconds: float) -> float:
        with self._condition:
            if self._deadline is None:
                self._deadline = monotonic() + seconds
            return self._deadline

    def wait(self) -> bool:
        with self._condition:
            if self._deadline is None:
                raise RuntimeError("Request the stop before waiting for it")
            remaining = max(0.0, self._deadline - monotonic())
            return self._condition.wait_for(lambda: self._starting == 0, remaining)
