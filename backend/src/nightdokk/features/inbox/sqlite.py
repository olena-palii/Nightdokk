import sqlite3
from datetime import datetime
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.inbox.models import InboxItem


def _item(row: sqlite3.Row) -> InboxItem:
    return InboxItem(
        id=UUID(row["id"]),
        text=row["text"],
        created_at=datetime.fromisoformat(row["created_at"]),
    )


class SqliteInboxRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def add(self, item: InboxItem) -> None:
        with self._database.write() as conn:
            conn.execute(
                "INSERT INTO inbox_items (id, text, created_at) VALUES (?, ?, ?)",
                (str(item.id), item.text, item.created_at.isoformat()),
            )

    def list_kept(self) -> list[InboxItem]:
        with self._database.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM inbox_items WHERE dismissed_at IS NULL "
                "ORDER BY created_at DESC, rowid DESC"
            ).fetchall()
        return [_item(row) for row in rows]

    def dismiss(self, item_id: UUID, at: datetime) -> InboxItem | None:
        with self._database.write() as conn:
            conn.execute(
                "UPDATE inbox_items SET dismissed_at = ? WHERE id = ? AND dismissed_at IS NULL",
                (at.isoformat(), str(item_id)),
            )
            row = conn.execute("SELECT * FROM inbox_items WHERE id = ?", (str(item_id),)).fetchone()
        return None if row is None else _item(row)
