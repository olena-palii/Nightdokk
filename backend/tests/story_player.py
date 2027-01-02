import json
import re
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path
from typing import Annotated, Any, Literal, cast

import pytest
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

from nightdokk.core.pull_request_checks import CheckOutcome, PullRequestState
from story_answers import Json, NormalForm, filled
from story_requests import GitHubTrouble, PodmanTrouble
from story_world import Answer, Asked, StoryWorld

_LINE_BREAK = re.compile(r"\r\n|\r|\n")

STORIES = Path(__file__).parents[2] / "server" / "stories"
ROUND_SECONDS = 10

PodmanRequest = Literal[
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
GitHubRequest = Literal[
    "refresh_copy",
    "push",
    "find",
    "read",
    "comments",
    "log",
    "open",
    "close",
    "reopen",
    "merge",
    "rerun",
    "answer",
    "resolve",
]
type Request = PodmanRequest | GitHubRequest


class _Step(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class SentFile(_Step):
    name: str
    type: str
    content: str


class Call(_Step):
    call: Annotated[str, Field(pattern=r"^(GET|POST|PUT|DELETE) /api/")]
    body: Any = None
    form: dict[str, str] | None = None
    files: tuple[SentFile, ...] = ()
    save_as: str | None = None


class AtOnce(_Step):
    at_once: Annotated[tuple[Call, ...], Field(min_length=2)]


class Container(_Step):
    container: Annotated[int, Field(ge=1)]
    commits: str | None = None
    answers: tuple[str, ...] | None = None
    says: tuple[str, ...] = ()
    exits: int | None = None


class Pass(_Step):
    pass_seconds: Annotated[int, Field(ge=ROUND_SECONDS, multiple_of=ROUND_SECONDS)]


class Hold(_Step):
    hold: Request


class LetGo(_Step):
    let_go: Request


class Trouble(_Step):
    next: PodmanRequest
    gets: PodmanTrouble


class GitHubTroubleStep(_Step):
    next: GitHubRequest
    gets: GitHubTrouble


class Origin(_Step):
    origin: Literal["GitHub", "elsewhere"]


class MainMovesOn(_Step):
    main_moves_on: str


class Comment(_Step):
    says: str
    thread: str | None = None
    by: Literal["owner", "stranger"] = "owner"
    is_draft: bool = False


class PullRequestChange(_Step):
    pull_request: Annotated[int, Field(ge=7)]
    checks: dict[str, CheckOutcome] | None = None
    logs: dict[str, str] | None = None
    has_conflict: bool | None = None
    can_rerun: bool | None = None
    comment: Comment | None = None
    threads: dict[str, Literal["open", "resolved", "deleted"]] | None = None
    becomes: PullRequestState | None = None


class Podman(_Step):
    podman: Literal["gone", "back"]


class Restart(_Step):
    restart: Literal[True]


type GitHubStep = Origin | MainMovesOn | PullRequestChange
type RequestStep = Hold | LetGo | Trouble | GitHubTroubleStep | Podman
type Step = Call | AtOnce | Container | Pass | RequestStep | GitHubStep | Restart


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
        self._arrived, self._world.requests.sent = [], []
        self._act(step)
        self._world.turns.settle(in_turns=isinstance(step, AtOnce))
        if isinstance(step, AtOnce):
            self._arrived.sort(key=lambda answer: json.dumps(answer["status"]))
        requests = cast(Json, self._world.requests.sent)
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
                if self._open or self._world.requests.held:
                    raise ValueError("A call or a held request still waits at the restart")
                self._world.restart()
            case Origin() | MainMovesOn() | PullRequestChange():
                self._change_github(step)
            case _:
                self._change_requests(step)

    def _change_github(self, step: GitHubStep) -> None:
        github = self._world.github
        match step:
            case Origin():
                github.set_origin(is_github=step.origin == "GitHub")
            case MainMovesOn():
                github.move_main_on(step.main_moves_on)
            case PullRequestChange():
                self._change_pull_request(step)

    def _change_pull_request(self, step: PullRequestChange) -> None:
        github, number = self._world.github, step.pull_request
        request = github.request(number)
        request.logs |= step.logs or {}
        if step.checks is not None:
            github.report_checks(number, step.checks)
        if step.has_conflict is not None:
            request.has_conflict = step.has_conflict
        if step.can_rerun is not None:
            request.can_rerun = step.can_rerun
        if (new := step.comment) is not None:
            may_change = new.by == "owner"
            github.comment(
                number, new.says, new.thread, may_change=may_change, is_draft=new.is_draft
            )
        for thread, state in (step.threads or {}).items():
            github.change_thread(number, thread, state)
        if step.becomes is not None:
            request.state = step.becomes

    def _change_requests(self, step: RequestStep) -> None:
        requests = self._world.requests
        match step:
            case Hold():
                if step.hold in requests.held:
                    raise ValueError(f"{step.hold} is held already")
                requests.held.add(step.hold)
            case LetGo():
                requests.held.remove(step.let_go)
            case Trouble() | GitHubTroubleStep():
                requests.troubles[step.next] = step.gets
            case Podman():
                self._world.podman.is_gone = step.podman == "gone"

    def _pass(self, seconds: int) -> None:
        for _ in range(seconds // ROUND_SECONDS):
            self._world.clock.offset += timedelta(seconds=ROUND_SECONDS)
            self._world.turns.settle()
            self._world.work_in_background()

    def _act_in_container(self, step: Container) -> None:
        podman, container = self._world.podman, f"container-{step.container}"
        if step.commits is not None:
            podman.commits(container, step.commits)
        if step.answers is not None:
            podman.answers(container, step.answers)
        podman.says(container, step.says)
        if step.exits is not None:
            podman.exits(container, step.exits)

    def _call(self, call: Call) -> None:
        method, path = str(filled(call.call, self._answers)).split(" ", 1)
        waiting = _Waiting(call.call, call.save_as)
        self._open.append(waiting)
        body = filled(call.body, self._answers)
        files = [("files", (each.name, each.content.encode(), each.type)) for each in call.files]
        form = cast(dict[str, str], filled(dict(call.form or {}), self._answers))
        fields = {name: _LINE_BREAK.sub("\r\n", value) for name, value in form.items()} or None
        self._world.call(Asked(method, path, body, fields, files or None), self._note(waiting))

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
        if self._open or self._world.requests.held or self._world.requests.troubles:
            raise ValueError("A call, a held request or a trouble is left at the end")
        self._world.github.require_untouched_owner()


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
