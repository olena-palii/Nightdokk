from datetime import UTC, datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from hypothesis import given
from hypothesis import strategies as st

from nightdokk.adapters.sqlite.database import Database
from nightdokk.adapters.sqlite.usage import SqliteTokenUsageRepository
from nightdokk.core.ports import TokenCounts, UsageRecord
from support import create_session

_NAMES = st.sampled_from(["a", "b"])
_COUNT = st.integers(0, 5)
_REPORTS = st.lists(
    st.tuples(_NAMES, _NAMES, st.builds(TokenCounts, _COUNT, _COUNT, _COUNT, _COUNT)),
    max_size=8,
)


@given(_REPORTS)
def test_whatever_is_reported_the_highest_total_of_each_is_recorded_once(
    reports: list[tuple[str, str, TokenCounts]],
) -> None:
    with TemporaryDirectory() as folder:
        database = Database(Path(folder) / "test.db")
        database.migrate()
        session = create_session(database, Path(folder))
        usage = SqliteTokenUsageRepository(database)
        highest: dict[tuple[str, str], tuple[int, ...]] = {}
        for conversation, total_of, counts in reports:
            record = UsageRecord(
                session.id,
                "claude",
                "default",
                total_of,
                counts,
                datetime(2026, 1, 1, tzinfo=UTC),
                (conversation, total_of),
            )
            usage.record_usage(record)
            usage.record_usage(record)
            new = (
                counts.input_tokens,
                counts.output_tokens,
                counts.cache_read_tokens,
                counts.cache_write_tokens,
            )
            key = (conversation, total_of)
            highest[key] = tuple(map(max, highest.get(key, (0, 0, 0, 0)), new))

        for model, recorded in usage.usage_by_model(session.id).items():
            expected = [total for (_, name), total in highest.items() if name == model]
            assert (
                recorded.input_tokens,
                recorded.output_tokens,
                recorded.cache_read_tokens,
                recorded.cache_write_tokens,
            ) == tuple(map(sum, zip(*expected, strict=True)))
        recorded_models = set(usage.usage_by_model(session.id))
        assert recorded_models == {name for (_, name), total in highest.items() if any(total)}
