from fastapi import FastAPI

from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.settings.api import build_settings_router
from nightdokk.features.settings.service import BackupSwitch, SettingsService
from nightdokk.features.settings.sqlite import SqliteThemeRepository


def install(app: FastAPI, database: Database, backups: BackupSwitch) -> None:
    service = SettingsService(backups, SqliteThemeRepository(database))
    app.include_router(build_settings_router(service))
