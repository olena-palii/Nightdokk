from datetime import timedelta

from hypothesis import given
from hypothesis import strategies as st
from hypothesis.stateful import RuleBasedStateMachine, invariant, rule

from demo.fakes import FakeClock
from nightdokk.features.device_gate.service import DEVICE_LIFETIME, DeviceRegistry


@given(st.text())
def test_a_made_up_secret_opens_nothing(secret: str) -> None:
    registry = DeviceRegistry(FakeClock())
    registry.new_link()

    assert not registry.link_works(secret)
    assert registry.redeem(secret) is None
    assert not registry.is_allowed(secret)


class LinksAndDevices(RuleBasedStateMachine):
    def __init__(self) -> None:
        super().__init__()
        self.clock = FakeClock()
        self.registry = DeviceRegistry(self.clock)
        self.unused: list[str] = []
        self.used: list[str] = []
        self.devices: dict[str, timedelta] = {}

    @rule()
    def make_link(self) -> None:
        self.unused.append(self.registry.new_link())

    @rule(first=st.booleans())
    def use_link(self, first: bool) -> None:
        if not self.unused:
            return
        code = self.unused.pop(0 if first else -1)
        token = self.registry.redeem(code)
        assert token is not None
        self.used.append(code)
        self.devices[token] = timedelta()

    @rule(days=st.integers(1, 20))
    def wait(self, days: int) -> None:
        self.clock.offset += timedelta(days=days)
        self.devices = {token: age + timedelta(days=days) for token, age in self.devices.items()}

    @invariant()
    def a_link_works_once(self) -> None:
        assert all(self.registry.link_works(code) for code in self.unused)
        assert all(self.registry.redeem(code) is None for code in self.used)

    @invariant()
    def a_device_is_allowed_for_its_lifetime(self) -> None:
        for token, age in self.devices.items():
            assert self.registry.is_allowed(token) == (age < DEVICE_LIFETIME)

    @invariant()
    def codes_and_tokens_are_not_interchangeable(self) -> None:
        assert not any(self.registry.is_allowed(code) for code in (*self.unused, *self.used))
        assert not any(self.registry.link_works(token) for token in self.devices)


TestLinksAndDevices = LinksAndDevices.TestCase
