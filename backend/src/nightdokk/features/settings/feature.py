from fastapi import FastAPI

from nightdokk.features.settings.api import build_settings_router
from nightdokk.features.settings.service import BackupSwitch, SettingsService


def install(app: FastAPI, backups: BackupSwitch) -> None:
    app.include_router(build_settings_router(SettingsService(backups)))
