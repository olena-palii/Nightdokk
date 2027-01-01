import os
import signal
from collections.abc import Callable
from threading import Thread, current_thread
from time import monotonic

_TERMINATE_TRIES = 50
_TERMINATE_SECONDS = 0.2


def lead_own_group() -> None:
    if os.getpgrp() != os.getpid():
        os.setpgrp()


class RunningWork:
    def __init__(self) -> None:
        self._threads: set[Thread] = set()

    def begin(self, job: Callable[[], None]) -> None:
        def run() -> None:
            try:
                job()
            finally:
                self._threads.discard(current_thread())

        thread = Thread(target=run, daemon=True)
        self._threads.add(thread)
        try:
            thread.start()
        except RuntimeError:
            self._threads.discard(thread)
            raise

    def _ends_within(self, seconds: float) -> bool:
        deadline = monotonic() + seconds
        for thread in tuple(self._threads):
            thread.join(max(0, deadline - monotonic()))
        return not self._threads

    def end(self, seconds: float) -> None:
        if self._ends_within(seconds):
            return
        for _ in range(_TERMINATE_TRIES):
            os.killpg(os.getpgrp(), signal.SIGTERM)
            if self._ends_within(_TERMINATE_SECONDS):
                return
