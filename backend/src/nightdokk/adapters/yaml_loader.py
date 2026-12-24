import yaml

from nightdokk.core.orchestrator import OrchestratorSpec, parse_orchestrator_data


def load_orchestrator_yaml(text: str) -> OrchestratorSpec:
    try:
        raw: object = yaml.safe_load(text)
    except yaml.YAMLError as exc:
        raise ValueError(f"Invalid orchestrator YAML: {exc}") from exc
    return parse_orchestrator_data(raw)
