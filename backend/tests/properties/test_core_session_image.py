import json
from pathlib import Path
from tempfile import TemporaryDirectory

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.session_image import IMAGE_LABEL, image_source_hash, is_built_from

FILES = st.dictionaries(st.sampled_from(["Containerfile", "a.sh", "b.json"]), st.binary(max_size=9))


def _written(folder: str, files: dict[str, bytes]) -> Path:
    directory = Path(folder)
    for name, content in files.items():
        (directory / name).write_bytes(content)
    return directory


@given(FILES, FILES, st.dictionaries(st.sampled_from(["version", "vendor"]), st.text(max_size=5)))
def test_an_image_is_current_only_when_it_was_built_from_the_same_files(
    built: dict[str, bytes], present: dict[str, bytes], other: dict[str, str]
) -> None:
    with TemporaryDirectory() as first, TemporaryDirectory() as second:
        label = image_source_hash(_written(first, built))
        running = image_source_hash(_written(second, present))
        labels = json.dumps({**other, IMAGE_LABEL: label})

        assert is_built_from(running, labels) == (built == present)
        assert not is_built_from(running, json.dumps(other or None))
