from collections.abc import Iterable
from dataclasses import dataclass
from typing import Protocol

from nightdokk.core.ports import AddedText

_ADVICE = (
    "Take each secret out of the commit that added it, and read it from the environment instead. "
    "If it is only an example or a test value, build it from parts or use one that does not look "
    "real. A comment that tells the search to skip a line does not count here."
)


@dataclass(frozen=True)
class FoundSecret:
    rule: str
    where: str


class SecretSearchPort(Protocol):
    def is_ready(self) -> bool: ...

    def find(self, texts: Iterable[AddedText]) -> list[FoundSecret]: ...


def secrets_report(found: Iterable[FoundSecret], limit: int) -> str:
    shown = list(dict.fromkeys(found))[:limit]
    lines = [f"A secret ({secret.rule}) in {secret.where}" for secret in shown]
    return "\n".join([*lines, "", _ADVICE])
