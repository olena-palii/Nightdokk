from typing import Protocol

from nightdokk.features.analytics.models import TaggedSessionUsage


class AnalyticsRepositoryPort(Protocol):
    def list_tags(self) -> list[str]: ...

    def tagged_usage(self, tags: tuple[str, ...]) -> list[TaggedSessionUsage]: ...
