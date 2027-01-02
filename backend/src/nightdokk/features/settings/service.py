from typing import Protocol

from nightdokk.features.settings.models import BackupSettings, BackupState, ThemeSettings


class BackupSwitch(Protocol):
    def set_auto_backup(self, enabled: bool) -> None: ...

    def backup_state(self) -> tuple[bool, str | None]: ...


class ThemeRepository(Protocol):
    def default_theme(self) -> str | None: ...

    def set_default_theme(self, name: str | None) -> None: ...


class SettingsService:
    def __init__(self, backups: BackupSwitch, themes: ThemeRepository) -> None:
        self._backups = backups
        self._themes = themes

    def backup(self) -> BackupState:
        auto_backup, failure = self._backups.backup_state()
        return BackupState(auto_backup=auto_backup, failure=failure)

    def change_backup(self, settings: BackupSettings) -> BackupState:
        self._backups.set_auto_backup(settings.auto_backup)
        return self.backup()

    def theme(self) -> ThemeSettings:
        return ThemeSettings(default_theme=self._themes.default_theme())

    def change_theme(self, settings: ThemeSettings) -> ThemeSettings:
        self._themes.set_default_theme(settings.default_theme)
        return self.theme()
