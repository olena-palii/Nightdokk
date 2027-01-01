from fastapi import APIRouter

from nightdokk.api.errors import http_errors
from nightdokk.core.ports import BackupFailedError
from nightdokk.features.settings.models import BackupSettings, BackupState, ThemeSettings
from nightdokk.features.settings.service import SettingsService


def build_settings_router(service: SettingsService) -> APIRouter:
    router = APIRouter(prefix="/api/settings", tags=["settings"])

    @router.get("/backup")
    def backup_settings() -> BackupState:
        return service.backup()

    @router.put("/backup")
    def change_backup_settings(settings: BackupSettings) -> BackupState:
        with http_errors((BackupFailedError, 503)):
            return service.change_backup(settings)

    @router.get("/theme")
    def theme_settings() -> ThemeSettings:
        return service.theme()

    @router.put("/theme")
    def change_theme_settings(settings: ThemeSettings) -> ThemeSettings:
        return service.change_theme(settings)

    return router
