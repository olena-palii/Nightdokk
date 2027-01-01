import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from typing import Annotated, Any, Literal, cast

import pytest
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

from story_answers import Json, NormalForm, filled
from story_world import Answer, StoryWorld

STORIES = Path(__file__).parents[2] / "server" / "stories"
ROUND_SECONDS = 10

Request = Literal[
    "clone",
    "clone_commit",
    "create",
    "start",
    "stop",
    "remove",
    "discard",
    "release_network",
    "fetch",
]


class _Step(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class Call(_Step):
    call: Annotated[str, Field(pattern=r"^(GET|POST|PUT|DELETE) /api/")]
    body: Any = None
    save_as: str | None = None


class AtOnce(_Step):
    at_once: Annotated[tuple[Call, ...], Field(min_length=2)]


class Container(_Step):
    container: Annotated[int, Field(ge=1)]
    commits: str | None = None
    says: tuple[str, ...] = ()
    exits: int | None = None


class Pass(_Step):
    pass_seconds: Annotated[int, Field(ge=ROUND_SECONDS, multiple_of=ROUND_SECONDS)]


class Hold(_Step):
    hold: Request


class LetGo(_Step):
    let_go: Request


class Trouble(_Step):
    next: Request
    gets: Literal["refused", "no answer"]


class Podman(_Step):
    podman: Literal["gone", "back"]


class Restart(_Step):
    restart: Literal[True]


type Step = Call | AtOnce | Container | Pass | Hold | LetGo | Trouble | Podman | Restart


class Story(_Step):
    about: Annotated[str, Field(min_length=1)]
    differs: str | None = None
    steps: Annotated[tuple[Step, ...], Field(min_length=1)]


_STORY = TypeAdapter(Story)


def story_names() -> list[str]:
    return sorted(path.stem for path in STORIES.glob("*.json"))


def read_story(name: str) -> Story:
    return _STORY.validate_json((STORIES / f"{name}.json").read_text(encoding="utf-8"))


@dataclass
class _Waiting:
    call: str
    save_as: str | None


class _Player:
    def __init__(self, world: StoryWorld, folder: Path) -> None:
        self._world = world
        self._answers: dict[str, Json] = {}
        self._arrived: list[dict[str, Json]] = []
        self._open: list[_Waiting] = []
        folders = {str(folder): "<folder>", str(folder.resolve()): "<folder>"}
        self._normal = NormalForm(folders)

    def play(self, step: Step) -> Json:
        self._arrived, self._world.podman.requests = [], []
        self._act(step)
        self._world.turns.settle(in_turns=isinstance(step, AtOnce))
        if isinstance(step, AtOnce):
            self._arrived.sort(key=lambda answer: json.dumps(answer["status"]))
        requests = cast(Json, self._world.podman.requests)
        written = step.model_dump(mode="json", exclude_defaults=True)
        return {
            "step": written,
            "answers": self._normal.of(list[Json](self._arrived)),
            "requests": self._normal.of(requests),
        }

    def _act(self, step: Step) -> None:
        match step:
            case Call():
                self._call(step)
            case AtOnce():
                for call in step.at_once:
                    self._call(call)
            case Container():
                self._act_in_container(step)
            case Pass():
                self._pass(step.pass_seconds)
            case Restart():
                if self._open or self._world.podman.held:
                    raise ValueError("A call or a held request still waits at the restart")
                self._world.restart()
            case _:
                self._change_podman(step)

    def _change_podman(self, step: Hold | LetGo | Trouble | Podman) -> None:
        podman = self._world.podman
        match step:
            case Hold():
                if step.hold in podman.held:
                    raise ValueError(f"{step.hold} is held already")
                podman.held.add(step.hold)
            case LetGo():
                podman.held.remove(step.let_go)
            case Trouble():
                podman.troubles[step.next] = step.gets
            case Podman():
                podman.is_gone = step.podman == "gone"

    def _pass(self, seconds: int) -> None:
        for _ in range(seconds // ROUND_SECONDS):
            self._world.clock.offset += timedelta(seconds=ROUND_SECONDS)
            self._world.turns.settle()
            self._world.work_in_background()

    def _act_in_container(self, step: Container) -> None:
        podman, container = self._world.podman, f"container-{step.container}"
        if step.commits is not None:
            podman.commits(container, step.commits)
        podman.says(container, step.says)
        if step.exits is not None:
            podman.exits(container, step.exits)

    def _call(self, call: Call) -> None:
        method, path = str(filled(call.call, self._answers)).split(" ", 1)
        waiting = _Waiting(call.call, call.save_as)
        self._open.append(waiting)
        body = filled(call.body, self._answers)
        self._world.call(method, path, body, self._note(waiting))

    def _note(self, waiting: _Waiting) -> Callable[[Answer], None]:
        def note(answer: Answer) -> None:
            self._open.remove(waiting)
            self._arrived.append(
                {"call": waiting.call, "status": answer.status, "body": answer.body}
            )
            if waiting.save_as is not None:
                self._answers[waiting.save_as] = answer.body

        return note

    def end(self) -> None:
        if self._open or self._world.podman.held or self._world.podman.troubles:
            raise ValueError("A call, a held request or a trouble is left at the end")


def lines_of_agents(story: Story) -> set[str]:
    return {line for step in story.steps if isinstance(step, Container) for line in step.says}


def play(story: Story, folder: Path) -> list[Json]:
    with pytest.MonkeyPatch.context() as patch:
        world = StoryWorld(folder, patch)
        try:
            player = _Player(world, folder)
            record = [player.play(step) for step in story.steps]
            player.end()
        finally:
            world.close()
    return record
