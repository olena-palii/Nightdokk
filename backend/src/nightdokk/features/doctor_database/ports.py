from typing import Protocol

from nightdokk.features.doctor_database.models import DatabaseState


class DatabaseProbe(Protocol):
    def inspect(self) -> DatabaseState: ...
