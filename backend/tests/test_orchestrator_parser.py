import pytest

from nightdokk.adapters.yaml_loader import load_orchestrator_yaml

VALID_YAML = """\
version: 1
name: feature-with-review
description: Review and fix a feature.
defaults:
  provider: claude
  mode: autonomous
steps:
  - id: review
    agent: reviewer
    prompt: Review the feature.
    needs_graphics: true
    human_gate: true
    on_success: done
    on_failure: fix
  - id: fix
    provider: codex
    agent: coder
    prompt: Address review feedback.
    max_retries: 2
    on_success: review
    on_failure: done
"""


def test_loads_valid_yaml() -> None:
    spec = load_orchestrator_yaml(VALID_YAML)
    review, fix = spec.steps
    assert spec.defaults.provider == "claude"
    assert review.needs_graphics and review.human_gate
    assert review.on_success == fix.on_failure == "done"
    assert review.on_failure == fix.id
    assert fix.on_success == review.id
    assert spec.retry_limit(fix) == 2


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("steps: [", "Invalid orchestrator YAML"),
        ("!!python/object:foo {}", "Invalid orchestrator YAML"),
        (VALID_YAML.replace("version: 1", "version: true"), "version"),
        (VALID_YAML.replace("max_retries: 2", 'max_retries: "2"'), "max_retries"),
        (VALID_YAML.replace("needs_graphics: true", "unexpected: true"), "unexpected"),
        (VALID_YAML.replace("id: fix", "id: review"), "Duplicate step"),
        (VALID_YAML.replace("id: fix", "id: done"), "reserved"),
        (VALID_YAML.split("steps:")[0] + "steps: []", "steps"),
        (VALID_YAML.replace("on_failure: fix", "on_failure: missing"), "unknown transition"),
        (VALID_YAML.replace("max_retries: 2", "max_retries: 0"), "Unbounded cycle"),
    ],
)
def test_rejects_invalid_yaml(text: str, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        load_orchestrator_yaml(text)
