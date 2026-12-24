from statistics import median

from nightdokk.features.analytics.models import TagAnalytics, TaggedSessionUsage
from nightdokk.features.analytics.ports import AnalyticsRepositoryPort


class AnalyticsService:
    def __init__(self, repository: AnalyticsRepositoryPort) -> None:
        self._repository = repository

    def list_tags(self) -> list[str]:
        return self._repository.list_tags()

    def compare(self, tags: tuple[str, ...]) -> list[TagAnalytics]:
        by_tag: dict[str, list[TaggedSessionUsage]] = {tag: [] for tag in tags}
        for row in self._repository.tagged_usage(tags):
            by_tag[row.tag].append(row)
        return [_summarize(tag, rows) for tag, rows in by_tag.items()]


def _summarize(tag: str, rows: list[TaggedSessionUsage]) -> TagAnalytics:
    durations = [row.duration_seconds for row in rows if row.duration_seconds is not None]
    input_tokens = [row.input_tokens for row in rows]
    output_tokens = [row.output_tokens for row in rows]
    return TagAnalytics(
        tag=tag,
        session_count=len(rows),
        completion_rate=sum(row.completed for row in rows) / len(rows) if rows else None,
        median_duration_seconds=median(durations) if durations else None,
        median_input_tokens=median(input_tokens) if rows else None,
        median_output_tokens=median(output_tokens) if rows else None,
        total_input_tokens=sum(input_tokens),
        total_output_tokens=sum(output_tokens),
        snapshot_ids=sorted({row.snapshot_id for row in rows}),
    )
