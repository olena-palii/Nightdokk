from hypothesis import given
from hypothesis import strategies as st

from nightdokk.features.connected_devices.models import device_name

_IPAD = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1"
_IPAD_AS_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1"
_ANDROID = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36"


@given(st.text())
def test_a_name_is_short_and_repeats_nothing_the_device_sent(user_agent: str) -> None:
    name = device_name(f"{user_agent}<script>")
    assert 0 < len(name) <= 40
    assert "<" not in name


@given(st.text(alphabet="xyz ;()"))
def test_known_devices_are_named_whatever_surrounds_the_mark(noise: str) -> None:
    assert device_name(noise + _IPAD) == "iPad, Safari"
    assert device_name(noise + _IPAD_AS_MAC) == "iPad or Mac, Safari"
    assert device_name(noise + _ANDROID) == "Android device, Chrome"
    assert device_name(noise) == "Unknown device"
