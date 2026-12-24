from collections.abc import Mapping
from graphlib import CycleError, TopologicalSorter
from typing import Annotated, Self, cast

from pydantic import Field, field_validator, model_validator

from nightdokk.core.models import DomainModel

NonEmpty = Annotated[str, Field(min_length=1)]
RetryCount = Annotated[int, Field(ge=0)]
DONE = "done"


class OrchestratorDefaults(DomainModel):
    provider: NonEmpty | None = None
    mode: NonEmpty | None = None
    max_retries: RetryCount = 0


class OrchestratorStep(DomainModel):
    id: NonEmpty
    provider: NonEmpty | None = None
    agent: NonEmpty
    mode: NonEmpty | None = None
    prompt: NonEmpty
    needs_graphics: bool = False
    human_gate: bool = False
    max_retries: RetryCount | None = None
    on_success: NonEmpty = DONE
    on_failure: NonEmpty = DONE


class OrchestratorSpec(DomainModel):
    version: int = Field(ge=1, le=1)
    name: NonEmpty
    description: str = ""
    defaults: OrchestratorDefaults = Field(default_factory=OrchestratorDefaults)
    steps: tuple[OrchestratorStep, ...] = Field(min_length=1)

    @field_validator("steps", mode="before")
    @classmethod
    def freeze_steps(cls, value: object) -> object:
        return tuple(cast(list[object], value)) if isinstance(value, list) else value

    def retry_limit(self, step: OrchestratorStep) -> int:
        return self.defaults.max_retries if step.max_retries is None else step.max_retries

    def _check_step(self, step: OrchestratorStep, steps_by_id: Mapping[str, object]) -> None:
        if (step.provider or self.defaults.provider) is None:
            raise ValueError(f"Step {step.id!r} requires a provider")
        if (step.mode or self.defaults.mode) is None:
            raise ValueError(f"Step {step.id!r} requires a mode")
        for target in (step.on_success, step.on_failure):
            if target != DONE and target not in steps_by_id:
                raise ValueError(f"Step {step.id!r} has unknown transition target {target!r}")

    @model_validator(mode="after")
    def validate_graph(self) -> Self:
        steps_by_id = {step.id: step for step in self.steps}
        if len(steps_by_id) != len(self.steps):
            raise ValueError("Duplicate step IDs")
        if DONE in steps_by_id:
            raise ValueError("Step ID 'done' is reserved")

        unbounded = {step.id for step in self.steps if self.retry_limit(step) == 0}
        graph: TopologicalSorter[str] = TopologicalSorter()
        for step in self.steps:
            self._check_step(step, steps_by_id)
            targets = (step.on_success, step.on_failure)
            if step.id in unbounded:
                graph.add(step.id, *(target for target in targets if target in unbounded))

        try:
            graph.prepare()
        except CycleError as exc:
            raise ValueError("Unbounded cycle requires a step with max_retries > 0") from exc
        return self


def parse_orchestrator_data(raw: object) -> OrchestratorSpec:
    return OrchestratorSpec.model_validate(raw)
