from pathlib import Path

import pytest
from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.session_files import check_attachment_name

FOLDER = Path("/folder")
PARTS = st.text(alphabet="ab. ~-", max_size=6)


@given(PARTS)
def test_an_accepted_name_stays_in_its_folder(name: str) -> None:
    try:
        check_attachment_name(name)
    except ValueError:
        assert name in {"", ".", ".."}
    else:
        placed = FOLDER / name
        assert (placed.parent, placed.name) == (FOLDER, name)


@given(PARTS, PARTS)
def test_a_name_with_a_folder_is_refused(before: str, after: str) -> None:
    with pytest.raises(ValueError, match="Upload name must be a filename"):
        check_attachment_name(f"{before}/{after}")
