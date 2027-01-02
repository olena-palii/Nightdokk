from collections.abc import Callable

from nightdokk.adapters.host import Completed
from nightdokk.core.pull_requests import GitHubPort, IsStopped


class Gh:
    def __init__(self, *answers: Completed) -> None:
        self.answers = list(answers)
        self._commands: list[tuple[str, ...]] = []
        self.read_commands: Callable[[], list[tuple[str, ...]]] = lambda: self._commands

    @property
    def commands(self) -> list[tuple[str, ...]]:
        return self.read_commands()

    def __call__(self, is_stopped: IsStopped, command: tuple[str, ...]) -> Completed:
        self._commands.append(command)
        return self.answers.pop(0)


type GitHubOf = Callable[[Gh], GitHubPort]
