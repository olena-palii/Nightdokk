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
    assert registry.redeem(secret, "iPad") is None
    assert registry.recognise(secret) is None


@given(st.integers(1, 600), st.integers(0, 1200))
def test_a_link_works_until_its_lifetime_passes(lifetime: int, waited: int) -> None:
    clock = FakeClock()
    registry = DeviceRegistry(clock, timedelta(seconds=lifetime))
    code = registry.new_link()
    clock.offset = timedelta(seconds=waited)

    assert registry.link_works(code) == (waited < lifetime)
    assert (registry.redeem(code, "iPad") is not None) == (waited < lifetime)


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
        token = self.registry.redeem(code, "iPad")
        assert token is not None
        self.used.append(code)
        self.devices[token] = timedelta()

    @rule()
    def forget_everything(self) -> None:
        self.registry.forget_everything()
        assert not any(self.registry.link_works(code) for code in self.unused)
        self.unused.clear()
        self.devices.clear()

    @rule(first=st.booleans())
    def remove_one_device(self, first: bool) -> None:
        if not self.devices:
            return
        token = tuple(self.devices)[0 if first else -1]
        device = self.registry.recognise(token)
        if device is None:
            return
        self.registry.remove(device.id)
        assert device.removed.is_set()
        del self.devices[token]

    @rule()
    def remove_all_devices(self) -> None:
        gone = [device for token in self.devices if (device := self.registry.recognise(token))]
        self.registry.remove_all()
        assert all(device.removed.is_set() for device in gone)
        assert not any(self.registry.recognise(token) for token in self.devices)
        self.devices.clear()

    @rule(days=st.integers(1, 20))
    def wait(self, days: int) -> None:
        self.clock.offset += timedelta(days=days)
        self.devices = {token: age + timedelta(days=days) for token, age in self.devices.items()}

    @invariant()
    def a_link_works_once(self) -> None:
        assert all(self.registry.link_works(code) for code in self.unused)
        assert all(self.registry.redeem(code, "iPad") is None for code in self.used)

    @invariant()
    def a_device_is_allowed_for_its_lifetime(self) -> None:
        allowed = {token for token, age in self.devices.items() if age < DEVICE_LIFETIME}
        assert len(self.registry.devices()) == len(allowed)
        assert {t for t in self.devices if self.registry.recognise(t) is not None} == allowed

    @invariant()
    def codes_and_tokens_are_not_interchangeable(self) -> None:
        assert not any(self.registry.recognise(code) for code in (*self.unused, *self.used))
        assert not any(self.registry.link_works(token) for token in self.devices)


TestLinksAndDevices = LinksAndDevices.TestCase
