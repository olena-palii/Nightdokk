from typing import get_args

from nightdokk.core.models import DomainEventKind, EventPayload


def test_every_event_kind_has_a_payload_model() -> None:
    assert {payload.kind for payload in get_args(EventPayload)} == set(get_args(DomainEventKind))
