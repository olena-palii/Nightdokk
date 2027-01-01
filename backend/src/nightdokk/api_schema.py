import json
import tempfile
from pathlib import Path
from typing import Any, get_args
from uuid import UUID

from pydantic import BaseModel, create_model

from nightdokk.adapters.clock import SystemClock
from nightdokk.adapters.connection import TlsConnection
from nightdokk.adapters.podman import LocalPodmanNode
from nightdokk.app.session_host import SessionStorage
from nightdokk.bootstrap import DatabaseFiles, SessionRuntime, build_app
from nightdokk.core.flags import FeatureFlags
from nightdokk.core.models import EventPayload, TruncatedPayload


def _event_payloads() -> type[BaseModel]:
    fields: dict[str, Any] = {
        payload.kind: (payload | TruncatedPayload, ...) for payload in get_args(EventPayload)
    }
    return create_model("EventPayloads", **fields)


def api_schema() -> dict[str, Any]:
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        app = build_app(
            flags=FeatureFlags(),
            database=DatabaseFiles(root / "schema.db"),
            git_binary=Path("git"),
            runtime=SessionRuntime(
                execution=LocalPodmanNode(Path("podman"), UUID(int=0)),
                providers={},
                connection=TlsConnection(),
                storage=SessionStorage(
                    root / "sessions", root / "artifacts", max_events=1, max_stream_bytes=1
                ),
                image="schema",
                clock=SystemClock(),
                home=root,
            ),
        )
        schema = app.openapi()
    payloads = _event_payloads().model_json_schema(
        mode="serialization", ref_template="#/components/schemas/{model}"
    )
    components = schema["components"]["schemas"]
    for name, definition in payloads.pop("$defs").items():
        components.setdefault(name, definition)
    components[payloads["title"]] = payloads
    return schema


if __name__ == "__main__":
    print(json.dumps(api_schema(), sort_keys=True))
