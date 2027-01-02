import shlex
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

RED_EXIT_CODE = 1


@dataclass(frozen=True)
class CheckSet:
    commands: tuple[tuple[str, ...], ...]

    def __post_init__(self) -> None:
        if not self.commands or not all(self.commands):
            raise ValueError("A check set needs at least one command, and no command is empty")

    def script(self) -> str:
        lines = (
            f"printf '%s\\n' {shlex.quote('$ ' + shlex.join(command))} && "
            f"{shlex.join(command)} || exit {RED_EXIT_CODE}"
            for command in self.commands
        )
        return "\n".join(("exec 2>&1", *lines))


NIGHTDOKK_CHECKS = CheckSet(
    commands=(
        ("npm", "ci", "--prefix", "frontend"),
        ("npm", "run", "check:frontend"),
        ("npm", "ci", "--prefix", "server"),
        ("npm", "run", "check:server"),
    )
)


@dataclass(frozen=True)
class PendingCheck:
    run_id: UUID
    commit: str
    repository: Path


def verdict(exit_code: int | None, *, timed_out: bool) -> bool | None:
    if timed_out or exit_code == RED_EXIT_CODE:
        return False
    if exit_code == 0:
        return True
    return None
