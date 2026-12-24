from typing import Protocol


class CommandResult(Protocol):
    @property
    def exit_code(self) -> int: ...

    @property
    def stdout(self) -> str: ...

    @property
    def stderr(self) -> str: ...


class HostProbe(Protocol):
    def run(self, arguments: tuple[str, ...]) -> CommandResult: ...

    def is_listening(self, port: int) -> bool: ...
