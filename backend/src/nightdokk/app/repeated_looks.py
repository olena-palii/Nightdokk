import logging
from abc import ABC, abstractmethod
from collections.abc import Hashable, Sequence
from datetime import datetime
from threading import Event
from typing import ClassVar

from nightdokk.core.ports import ClockPort
from nightdokk.core.pull_requests import IsStopped

_logger = logging.getLogger(__name__)
_LOOK_SECONDS = 2


class RepeatedLooks[T](ABC):
    at_what: ClassVar[str]

    def __init__(self, clock: ClockPort) -> None:
        self._clock = clock
        self._not_before: dict[Hashable, datetime] = {}

    @abstractmethod
    def _listed(self) -> Sequence[T]: ...

    @abstractmethod
    def _key(self, each: T) -> Hashable: ...

    @abstractmethod
    def _look(self, each: T, is_stopped: IsStopped) -> None: ...

    def _is_due(self, each: T, now: datetime) -> bool:
        return True

    def run(self, stopped: Event) -> None:
        while not stopped.wait(_LOOK_SECONDS):
            try:
                self.tick(stopped.is_set)
            except Exception:
                _logger.exception("Nightdokk could not look at %s", self.at_what)

    def tick(self, is_stopped: IsStopped) -> None:
        listed = self._listed()
        keys = {self._key(each) for each in listed}
        self._not_before = {key: at for key, at in self._not_before.items() if key in keys}
        for each in listed:
            if is_stopped():
                return
            now = self._clock.now()
            if self._not_before.get(self._key(each), now) <= now and self._is_due(each, now):
                self._look(each, is_stopped)
