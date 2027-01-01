from uuid import UUID

from nightdokk.features.request_answers.ports import RequestAnswersRepositoryPort


class RequestAnswers:
    def __init__(self, repository: RequestAnswersRepositoryPort) -> None:
        self._repository = repository

    def continue_without_checks(self, run_id: UUID, commit: str) -> None:
        if not self._repository.continue_without_checks(run_id, commit):
            raise ValueError("The run does not ask about the checks of this commit any more")

    def fix_conflict(self, run_id: UUID, commit: str) -> None:
        if not self._repository.fix_conflict(run_id, commit):
            raise ValueError("The run has no conflict that waits for you now")

    def check_again(self, run_id: UUID, commit: str) -> None:
        if not self._repository.check_again(run_id, commit):
            raise ValueError("The checks of this commit cannot be started again now")
