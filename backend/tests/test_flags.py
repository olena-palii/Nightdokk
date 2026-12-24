import pytest

from nightdokk.core.flags import FeatureFlags, InvalidFeatureFlagError


def test_defaults_match_mvp_contract() -> None:
    flags = FeatureFlags.from_env_mapping({})
    assert flags.yaml_orchestrator is True
    assert flags.audio_notifications is True


def test_env_overrides_are_parsed() -> None:
    flags = FeatureFlags.from_env_mapping(
        {
            "NIGHTDOKK_FF_AUDIO_NOTIFICATIONS": "off",
            "NIGHTDOKK_FF_YAML_ORCHESTRATOR": "0",
        }
    )
    assert flags.audio_notifications is False
    assert flags.yaml_orchestrator is False


def test_invalid_flag_value_fails_fast() -> None:
    with pytest.raises(InvalidFeatureFlagError):
        FeatureFlags.from_env_mapping({"NIGHTDOKK_FF_AUDIO_NOTIFICATIONS": "maybe"})
