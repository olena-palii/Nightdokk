from collections.abc import Iterator
from dataclasses import dataclass, replace
from enum import Enum, auto


class Version(Enum):
    OLD = auto()
    NEW = auto()


class Protection(Enum):
    RELOAD_FOR_ANOTHER_COMMIT = auto()
    COMPARE_THE_PAGE_AT_THE_FIRST_ANSWER = auto()
    CHECK_AGAIN_AFTER_A_FAILED_CHECK = auto()
    SHOW_NEW_PAGES_BEFORE_THE_API = auto()
    COMPARE_OWN_SCRIPTS_ONLY = auto()


@dataclass(frozen=True)
class State:
    backend: Version | None = Version.OLD
    pages: Version = Version.OLD
    code: Version = Version.OLD
    loaded_with: Version | None = None
    checked: bool = False
    updates: int = 2
    manual_reloads: int = 2
    failed_checks: int = 1
    useless_reload: bool = False


@dataclass(frozen=True)
class Model:
    without: frozenset[Protection] = frozenset()

    def _has(self, protection: Protection) -> bool:
        return protection not in self.without

    def next_states(self, state: State) -> Iterator[State]:
        yield from self._nightdokk(state)
        if state.manual_reloads > 0:
            yield self._load(replace(state, manual_reloads=state.manual_reloads - 1))
        if state.backend is not None:
            yield from self._answer(state, state.backend)

    def _nightdokk(self, state: State) -> Iterator[State]:
        if state.backend is not None and state.updates > 0:
            yield replace(state, backend=None, updates=state.updates - 1)
        if state.backend is None:
            for version in Version:
                yield replace(state, backend=version, pages=version)
                if not self._has(Protection.SHOW_NEW_PAGES_BEFORE_THE_API):
                    yield replace(state, backend=version)
        elif state.pages is not state.backend:
            yield replace(state, pages=state.backend)

    def _load(self, state: State) -> State:
        return replace(state, code=state.pages, loaded_with=None, checked=False)

    def _answer(self, state: State, backend: Version) -> Iterator[State]:
        if state.checked:
            another = state.loaded_with is not backend
            if another and self._has(Protection.RELOAD_FOR_ANOTHER_COMMIT):
                yield self._load(state)
            return
        known = replace(state, loaded_with=backend, checked=True)
        if not self._has(Protection.COMPARE_THE_PAGE_AT_THE_FIRST_ANSWER):
            yield known
            return
        if state.failed_checks > 0:
            tries_again = self._has(Protection.CHECK_AGAIN_AFTER_A_FAILED_CHECK)
            unknown = state if tries_again else known
            yield replace(unknown, failed_checks=state.failed_checks - 1)
        if state.code is state.pages and self._has(Protection.COMPARE_OWN_SCRIPTS_ONLY):
            yield known
        else:
            loaded = self._load(state)
            yield replace(loaded, useless_reload=loaded.code is state.code)


@dataclass(frozen=True)
class Explored:
    states: int
    broken: set[str]


def explore(model: Model) -> Explored:
    first = State()
    seen, waiting = {first}, [first]
    broken = set[str]()
    while waiting:
        state = waiting.pop()
        after = set(model.next_states(state))
        settled = not any(
            following.updates == state.updates and following.manual_reloads == state.manual_reloads
            for following in after
        )
        if settled and state.code is not state.backend:
            broken.add("an old page stays open with a new backend")
        if state.useless_reload:
            broken.add("the page reloads for nothing")
        for following in after - seen:
            seen.add(following)
            waiting.append(following)
    return Explored(len(seen), broken)
