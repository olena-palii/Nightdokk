from hypothesis import given
from hypothesis import strategies as st

from nightdokk.core.forbidden import ForbiddenPhrases, parse_phrases

LETTERS = st.text(alphabet="abcdefghijklmnopqrstuvwxyzäöü0123456789", min_size=1, max_size=8)
WORDS = st.lists(LETTERS, min_size=1, max_size=3)
SEPARATORS = st.sampled_from(["", " ", "-", "_", "  ", " - ", "\t", "_-"])
BOUNDARIES = st.sampled_from(["", " ", "-", "_", ".", "/", "(", "\n"])


@st.composite
def spelled(draw: st.DrawFn, words: list[str]) -> str:
    text = ""
    for index, word in enumerate(words):
        cased = "".join(draw(st.sampled_from((c.lower(), c.upper()))) for c in word)
        text += cased if index == 0 else draw(SEPARATORS) + cased
    return text


@given(WORDS, st.data(), BOUNDARIES, BOUNDARIES)
def test_any_spelling_between_non_letters_is_found(
    words: list[str], data: st.DataObject, before: str, after: str
) -> None:
    forbidden = ForbiddenPhrases.of([" ".join(words)])
    text = f"{before}{data.draw(spelled(words))}{after}"
    assert forbidden.mentions(text)


@given(LETTERS, st.data())
def test_a_letter_or_digit_next_to_the_phrase_is_no_match(word: str, data: st.DataObject) -> None:
    forbidden = ForbiddenPhrases.of([word])
    spelling = data.draw(spelled([word]))
    glue = data.draw(LETTERS)
    assert forbidden.mentions(f"{glue}{spelling}") == []
    assert forbidden.mentions(f"{spelling}{glue}") == []


@given(WORDS, WORDS)
def test_other_words_are_no_match(words: list[str], other: list[str]) -> None:
    forbidden = ForbiddenPhrases.of([" ".join(words)])
    text = " ".join(other)
    squashed = "".join(words).lower()
    assert bool(forbidden.mentions(text)) <= (squashed in "".join(other).lower())


@given(WORDS, st.integers(min_value=0, max_value=5))
def test_the_line_of_a_mention_is_counted_from_one(words: list[str], lines: int) -> None:
    forbidden = ForbiddenPhrases.of([" ".join(words)])
    text = "\n" * lines + " ".join(words)
    assert [mention.line for mention in forbidden.mentions(text)] == [lines + 1]


@given(st.lists(st.text(alphabet="-_ .,;:!?", max_size=5), max_size=4))
def test_an_entry_without_letters_never_matches(entries: list[str]) -> None:
    assert ForbiddenPhrases.of(entries).rules == ()


@given(st.lists(LETTERS, max_size=5), st.lists(st.text(alphabet=" \t", max_size=3), max_size=5))
def test_comments_and_blank_lines_are_not_entries(entries: list[str], blanks: list[str]) -> None:
    lines = [*entries, "# " + "x", *blanks]
    assert parse_phrases("\n".join(lines)) == tuple(entries)
