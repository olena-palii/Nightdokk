from pydantic import BaseModel, ConfigDict, StrictBool


class BackupSettings(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    auto_backup: StrictBool
