from typing import Annotated

from pydantic import BaseModel, ConfigDict, StrictBool, StringConstraints

ThemeName = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9-]*$", max_length=64)]


class BackupSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    auto_backup: StrictBool


class BackupState(BackupSettings):
    failure: str | None


class ThemeSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    default_theme: ThemeName | None
