import os
from collections.abc import Mapping
from dataclasses import dataclass, replace
from pathlib import Path

from pydantic import TypeAdapter

from nightdokk.adapters.podman import PodmanLimits
from nightdokk.core.flags import FeatureFlags

_LIMIT_VARIABLES = {"cpus": "NIGHTDOKK_SESSION_CPUS", "memory_mb": "NIGHTDOKK_SESSION_MEMORY_MB"}
_START_SCRIPTS = TypeAdapter(dict[str, str | None])


@dataclass(frozen=True)
class DatabaseFiles:
    path: Path
    backup_directory: Path | None = None

    @property
    def backups(self) -> Path:
        if self.backup_directory is not None:
            return self.backup_directory
        return self.path.parent / "backups"


def required(name: str) -> str:
    value = os.environ.get(name)
    if not value:
        raise RuntimeError(f"{name} environment variable must be set")
    return value


def database_files_from_env() -> DatabaseFiles:
    path = Path(required("NIGHTDOKK_DB_PATH")).resolve()
    backups = os.environ.get("NIGHTDOKK_BACKUP_DIR")
    return DatabaseFiles(path, Path(backups).resolve() if backups else None)


def load_project_folder_from_env(default: Path) -> Path:
    value = os.environ.get("NIGHTDOKK_PROJECT_DIR")
    if not value:
        return default
    folder = Path(value)
    if not folder.is_absolute() or not folder.is_dir():
        raise RuntimeError(f"NIGHTDOKK_PROJECT_DIR must be an existing absolute folder: {value}")
    return folder.resolve()


def load_feature_flags_from_env() -> FeatureFlags:
    return FeatureFlags.from_env_mapping(os.environ)


def load_start_scripts_from_env(environment: Mapping[str, str]) -> dict[str, str | None] | None:
    loaded = environment.get("NIGHTDOKK_START_SCRIPTS")
    return None if loaded is None else _START_SCRIPTS.validate_json(loaded)


def _whole_number(name: str, raw: str) -> int:
    if not (raw.isascii() and raw.isdigit()):
        raise ValueError(f"{name} must be a whole number, got {raw!r}")
    return int(raw)


def logs_requests_from_env(environment: Mapping[str, str]) -> bool:
    return environment.get("NIGHTDOKK_REQUEST_LOG") != "off"


def podman_limits(min_free_bytes: int) -> PodmanLimits:
    return replace(load_podman_limits_from_env(os.environ), min_free_bytes=min_free_bytes)


def load_podman_limits_from_env(environment: Mapping[str, str]) -> PodmanLimits:
    return PodmanLimits(
        **{
            field: _whole_number(name, environment[name])
            for field, name in _LIMIT_VARIABLES.items()
            if name in environment
        }
    )
