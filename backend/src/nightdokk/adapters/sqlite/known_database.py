from pathlib import Path

from nightdokk.adapters.sqlite.database import (
    Database,
    applied_migrations,
    migration_directories,
    migration_files,
)


class UnknownMigrationsError(Exception):
    def __init__(self, names: list[str]) -> None:
        super().__init__(
            f"This version of Nightdokk does not know {', '.join(names)}, which the database has. "
            "Install a version that knows it: npm run update. Or start a checkout that knows it: "
            "npm start -- --here"
        )


def refuse_unknown_migrations(path: Path) -> None:
    if not path.exists():
        return
    database = Database(path)
    with database.connect() as conn:
        applied = applied_migrations(conn)
    database.close()
    known = {file.name for file in migration_files(migration_directories())}
    if unknown := sorted(applied - known):
        raise UnknownMigrationsError(unknown)
