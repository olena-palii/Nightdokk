from typing import Protocol

from nightdokk.features.settings.models import BackupSettings


class BackupSwitch(Protocol):
    def auto_backup(self) -> bool: ...

    def set_auto_backup(self, enabled: bool) -> None: ...


class SettingsService:
    def __init__(self, backups: BackupSwitch) -> None:
        self._backups = backups

    def backup(self) -> BackupSettings:
        return BackupSettings(auto_backup=self._backups.auto_backup())

    def change_backup(self, settings: BackupSettings) -> BackupSettings:
        self._backups.set_auto_backup(settings.auto_backup)
        return self.backup()
