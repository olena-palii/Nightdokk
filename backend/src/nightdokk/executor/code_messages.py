from pydantic import Field

from nightdokk.executor.fields import Commit, Count, Message


class CodeFolder(Message):
    folder: str = Field(
        description="A path on the computer of this executor, of a checkout of Nightdokk itself"
    )


class CodeCommit(Message):
    commit: Commit


class CodeVersion(Message):
    commit: Commit
    changed: bool


class CodeRemote(Message):
    found: bool


class MainQuestion(CodeFolder):
    commit: Commit
    latest: Commit
    limit: Count = Field(description="The answer names at most so many missing commits")


class TitledCommit(Message):
    commit: Commit
    title: str


class MainAnswer(Message):
    ahead: Count
    behind: Count
    missing: tuple[TitledCommit, ...]
    changed_files: tuple[str, ...]


class ExpectedFile(Message):
    path: str
    git_id: str | None = Field(description="Null when the commit must not have the file")


class FilesQuestion(CodeFolder):
    commit: Commit
    files: tuple[ExpectedFile, ...]


class FilesAnswer(Message):
    same: bool
