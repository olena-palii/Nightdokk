import json
import os
from collections.abc import Mapping
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path

import pytest

from demo.fakes import FakeProvider
from story_answers import Json, NormalForm
from story_player import STORIES, lines_of_agents, play, read_story, story_names

RESULTS = STORIES / "results"
SHARED = STORIES / "shared"
WRITES = os.environ.get("STORIES") == "write"


def _is_recorded(path: Path, text: str) -> None:
    if WRITES:
        path.write_text(text, encoding="utf-8")
    recorded = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    assert json.loads(text) == recorded, "Python does something else now. Run npm run stories"


def _in_lines(record: list[Json]) -> str:
    rows = ",\n".join(_step_in_lines(step) for step in record if isinstance(step, dict))
    return f"[\n{rows}\n]\n"


def _step_in_lines(step: Mapping[str, Json]) -> str:
    fields = ",\n".join(f"  {json.dumps(key)}: {_field(value)}" for key, value in step.items())
    return f" {{\n{fields}\n }}"


def _field(value: Json) -> str:
    if not isinstance(value, list) or not value:
        return json.dumps(value, ensure_ascii=False)
    rows = ",\n".join(f"   {json.dumps(each, ensure_ascii=False)}" for each in value)
    return f"[\n{rows}\n  ]"


@pytest.mark.parametrize("name", story_names())
def test_a_story_goes_as_it_was_recorded(name: str, tmp_path: Path) -> None:
    record = play(read_story(name), tmp_path)
    _is_recorded(RESULTS / f"{name}.json", _in_lines(record))


def test_there_are_stories_and_no_result_without_one() -> None:
    names = story_names()
    assert "a-run-to-its-end" in names
    assert {path.stem for path in RESULTS.glob("*.json")} <= set(names)


def _time(value: object) -> str:
    if not isinstance(value, datetime):
        raise TypeError(value)
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def test_the_lines_of_the_pretend_agents_mean_what_was_recorded() -> None:
    lines = sorted({line for name in story_names() for line in lines_of_agents(read_story(name))})
    provider = FakeProvider()
    meaning = {
        line: [asdict(event) for event in provider.parse_stream_line(line)] for line in lines
    }
    known = {line: events for line, events in meaning.items() if events}
    assert known
    text = json.dumps(known, indent=2, default=_time)
    _is_recorded(SHARED / "agent-lines.json", f"{text}\n")


def test_answers_get_the_same_names_in_both_languages() -> None:
    cases = json.loads((SHARED / "normal-form.json").read_text(encoding="utf-8"))
    assert cases
    for case in cases:
        normal = NormalForm({"/tmp/story": "<folder>"})
        assert [normal.of(value) for value in case["values"]] == case["normal"], case["about"]
