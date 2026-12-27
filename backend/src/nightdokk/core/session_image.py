import hashlib
from pathlib import Path

from pydantic import TypeAdapter

IMAGE_LABEL = "nightdokk.image_source"
_LABELS = TypeAdapter(dict[str, str] | None)


def image_source_hash(directory: Path) -> str:
    digest = hashlib.sha256()
    for path in sorted(directory.iterdir()):
        if path.is_file() and not path.name.startswith("."):
            digest.update(path.name.encode() + b"\0" + path.read_bytes() + b"\0")
    return digest.hexdigest()


def labels_command(podman: str, image: str) -> tuple[str, ...]:
    return (podman, "image", "inspect", "--format", "{{json .Labels}}", image)


def is_built_from(directory: Path, labels: str) -> bool:
    found = _LABELS.validate_json(labels) or {}
    return found.get(IMAGE_LABEL) == image_source_hash(directory)
