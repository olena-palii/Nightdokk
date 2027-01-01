from typing import Annotated, Literal

from pydantic import ConfigDict, Field, TypeAdapter

from nightdokk.core.models import DomainModel

NonEmpty = Annotated[str, Field(min_length=1)]
WORK_STEP = "implement"


class RunProfile(DomainModel):
    version: Literal[2] = 2
    name: NonEmpty
    provider: NonEmpty
    mode: NonEmpty
    agent: NonEmpty
    prompt: NonEmpty
    needs_approval: bool


class _Graph(DomainModel):
    model_config = ConfigDict(extra="ignore")


class _GraphDefaults(_Graph):
    provider: NonEmpty | None = None
    mode: NonEmpty | None = None


class _GraphStep(_Graph):
    id: NonEmpty
    provider: NonEmpty | None = None
    mode: NonEmpty | None = None
    agent: NonEmpty
    prompt: NonEmpty
    human_gate: bool = False
    on_success: NonEmpty = "done"


class _GraphProfile(_Graph):
    version: Literal[1]
    name: NonEmpty
    defaults: _GraphDefaults = Field(default_factory=_GraphDefaults)
    steps: tuple[_GraphStep, ...]

    def only_step(self, step_id: str) -> RunProfile:
        step = next((step for step in self.steps if step.id == step_id), None)
        if step is None:
            raise ValueError(f"The workflow has no step {step_id!r}")
        if step.on_success != "done":
            raise ValueError(
                f"Step {step_id!r} is followed by another step, and Nightdokk no longer runs "
                "workflows of several steps"
            )
        return RunProfile.model_validate(
            {
                "name": self.name,
                "provider": step.provider or self.defaults.provider,
                "mode": step.mode or self.defaults.mode,
                "agent": step.agent,
                "prompt": step.prompt,
                "needs_approval": step.human_gate,
            }
        )


_STORED: TypeAdapter[RunProfile | _GraphProfile] = TypeAdapter(
    Annotated[RunProfile | _GraphProfile, Field(discriminator="version")]
)


def parse_profile(payload_json: str, step_id: str) -> RunProfile:
    stored = _STORED.validate_json(payload_json)
    return stored.only_step(step_id) if isinstance(stored, _GraphProfile) else stored
