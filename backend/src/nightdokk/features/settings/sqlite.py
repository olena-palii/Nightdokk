from nightdokk.adapters.sqlite.database import Database


class SqliteThemeRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def default_theme(self) -> str | None:
        with self._database.connect() as conn:
            row = conn.execute("SELECT default_theme FROM settings WHERE id = 1").fetchone()
        return None if row["default_theme"] is None else str(row["default_theme"])

    def set_default_theme(self, name: str | None) -> None:
        with self._database.write() as conn:
            conn.execute("UPDATE settings SET default_theme = ? WHERE id = 1", (name,))
