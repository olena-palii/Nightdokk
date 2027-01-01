from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from uuid import UUID

from nightdokk.core.run_pull_requests import RunPullRequestsPort
from nightdokk.core.run_returns import ChecksFailed, MentionRefused, ReturnReason
from nightdokk.core.run_stages import RunFacts, checks_remark, mention_remark


@dataclass(frozen=True)
class RunRemarks:
    check_log: Callable[[UUID, str], str | None]
    pull_requests: RunPullRequestsPort

    def write(self, run_id: UUID, reason: ReturnReason, facts: RunFacts, artifacts: Path) -> str:
        if isinstance(reason, MentionRefused):
            return mention_remark(reason.report)
        parts = self.pull_requests.remarks(run_id, artifacts)
        commit = reason.commit
        failed = commit is not None and facts.checks_passed.get(commit) is False
        if isinstance(reason, ChecksFailed) or failed:
            log = None if commit is None else self.check_log(run_id, commit)
            parts = [checks_remark(commit, log), *parts]
        return "\n\n".join(parts)
