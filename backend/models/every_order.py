from collections import deque
from collections.abc import Callable, Hashable, Iterator
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Step[S]:
    label: str
    state: S


class Steps[S](Protocol):
    def steps(self, s: S) -> Iterator[Step[S]]: ...

    def by_itself(self, s: S) -> Iterator[Step[S]]: ...


@dataclass(frozen=True)
class Guarantees[S]:
    always: Callable[[S], Iterator[str]]
    in_the_end: Callable[[S], Iterator[str]]


@dataclass(frozen=True)
class Explored:
    states: int
    broken: dict[str, tuple[str, ...]]


def explore[S: Hashable](model: Steps[S], start: S, guarantees: Guarantees[S]) -> Explored:
    paths: dict[S, tuple[str, ...]] = {start: ()}
    waiting, broken = deque([start]), dict[str, tuple[str, ...]]()
    while waiting:
        state = waiting.popleft()
        found = list(guarantees.always(state))
        if not list(model.by_itself(state)):
            found.extend(guarantees.in_the_end(state))
        for name in found:
            broken.setdefault(name, paths[state])
        for step in model.steps(state):
            if step.state not in paths:
                paths[step.state] = (*paths[state], step.label)
                waiting.append(step.state)
    return Explored(len(paths), broken)
