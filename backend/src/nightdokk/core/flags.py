from collections.abc import Mapping
from dataclasses import dataclass

_TRUTHY = frozenset({"1", "true", "yes", "on"})
_FALSY = frozenset({"0", "false", "no", "off"})


class InvalidFeatureFlagError(ValueError):
    pass


def _parse_bool(name: str, raw: str) -> bool:
    normalized = raw.strip().lower()
    if normalized in _TRUTHY:
        return True
    if normalized in _FALSY:
        return False
    raise InvalidFeatureFlagError(f"Invalid boolean value for feature flag '{name}': {raw!r}")


@dataclass(frozen=True, slots=True)
class FeatureFlags:
    yaml_orchestrator: bool = True
    audio_notifications: bool = True

    @classmethod
    def from_env_mapping(
        cls, env: Mapping[str, str], prefix: str = "NIGHTDOKK_FF_"
    ) -> "FeatureFlags":
        retired = f"{prefix}AUTO_BACKUP"
        if retired in env:
            raise InvalidFeatureFlagError(
                f"{retired} is no longer a feature flag: unset it and turn backups on in Settings"
            )
        defaults = cls()

        def read(field_name: str, default: bool) -> bool:
            key = f"{prefix}{field_name.upper()}"
            if key not in env:
                return default
            return _parse_bool(key, env[key])

        return cls(
            yaml_orchestrator=read("yaml_orchestrator", defaults.yaml_orchestrator),
            audio_notifications=read("audio_notifications", defaults.audio_notifications),
        )

    def as_dict(self) -> dict[str, bool]:
        return {
            "yaml_orchestrator": self.yaml_orchestrator,
            "audio_notifications": self.audio_notifications,
        }
