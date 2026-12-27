import logging
import sqlite3
from collections.abc import Generator, Iterable
from contextlib import closing, contextmanager
from datetime import datetime
from pathlib import Path
from uuid import UUID

from nightdokk.adapters.sqlite.database import Database
from nightdokk.features.connected_devices.models import Device, NetworkAddress

_logger = logging.getLogger(__name__)
_UNREADABLE = (sqlite3.SQLITE_ERROR, sqlite3.SQLITE_CORRUPT, sqlite3.SQLITE_NOTADB)


@contextmanager
def _best_effort() -> Generator[None]:
    try:
        yield
    except sqlite3.Error:
        _logger.warning("The list of connected devices was not brought up to date", exc_info=True)


def _device(row: sqlite3.Row) -> Device:
    seen = datetime.fromisoformat(row["last_seen_at"])
    return Device(
        id=UUID(row["id"]),
        name=row["name"],
        connected_at=datetime.fromisoformat(row["connected_at"]),
        last_seen_at=seen,
        expires_at=datetime.fromisoformat(row["expires_at"]),
        seen_saved_at=seen,
    )


def _tokens_with_access(conn: sqlite3.Connection) -> set[bytes] | None:
    try:
        for table in ("remote_access", "connected_devices"):
            found = conn.execute(f"PRAGMA integrity_check({table})").fetchone()[0]
            if found != "ok":
                _logger.warning("Remote access is turned off: %s is damaged: %s", table, found)
                return None
        if conn.execute("SELECT 1 FROM remote_access").fetchone() is None:
            return None
        return {row[0] for row in conn.execute("SELECT token_digest FROM connected_devices")}
    except sqlite3.Error as error:
        if (error.sqlite_errorcode or 0) & 0xFF not in _UNREADABLE:
            raise
        _logger.warning("Remote access is turned off: its devices cannot be read", exc_info=True)
        return None


def keep_only_current_access(copy: Path, current: sqlite3.Connection | None) -> None:
    allowed = None if current is None else _tokens_with_access(current)
    with closing(sqlite3.connect(copy)) as conn, conn:
        table = conn.execute("SELECT 1 FROM sqlite_master WHERE name = 'connected_devices'")
        if table.fetchone() is None:
            return
        conn.execute("PRAGMA fullfsync = ON")
        conn.execute("PRAGMA foreign_keys = ON")
        if allowed is None:
            conn.execute("DELETE FROM remote_access")
        for (token,) in conn.execute("SELECT token_digest FROM connected_devices").fetchall():
            if token not in (allowed or ()):
                conn.execute("DELETE FROM connected_devices WHERE token_digest = ?", (token,))


class SqliteRemoteAccessStore:
    def __init__(self, database: Database) -> None:
        self._database = database

    def address(self) -> NetworkAddress | None:
        with self._database.connect() as conn:
            row = conn.execute("SELECT address, port FROM remote_access").fetchone()
        return None if row is None else NetworkAddress(row["address"], row["port"])

    def turn_on(self, address: NetworkAddress) -> None:
        with self._database.write() as conn:
            conn.execute("DELETE FROM remote_access")
            conn.execute(
                "INSERT INTO remote_access (id, address, port) VALUES (1, ?, ?)",
                (address.host, address.port),
            )

    def turn_off(self) -> None:
        with self._database.write() as conn:
            conn.execute("DELETE FROM remote_access")

    def devices(self) -> dict[bytes, Device]:
        with self._database.connect() as conn:
            rows = conn.execute("SELECT * FROM connected_devices ORDER BY rowid").fetchall()
        return {row["token_digest"]: _device(row) for row in rows}

    def add(self, token_digest: bytes, device: Device) -> None:
        with self._database.write() as conn:
            conn.execute(
                """
                INSERT INTO connected_devices (
                    token_digest, id, name, connected_at, last_seen_at, expires_at
                ) VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    token_digest,
                    str(device.id),
                    device.name,
                    device.connected_at.isoformat(),
                    device.last_seen_at.isoformat(),
                    device.expires_at.isoformat(),
                ),
            )

    def remove(self, device_id: UUID) -> None:
        with self._database.write() as conn:
            conn.execute("DELETE FROM connected_devices WHERE id = ?", (str(device_id),))

    def remove_all(self) -> None:
        with self._database.write() as conn:
            conn.execute("DELETE FROM connected_devices")

    def drop_expired(self, token_digests: Iterable[bytes]) -> bool:
        with _best_effort(), self._database.write() as conn:
            conn.executemany(
                "DELETE FROM connected_devices WHERE token_digest = ?",
                [(digest,) for digest in token_digests],
            )
            return True
        return False

    def note_seen(self, token_digest: bytes, at: datetime) -> None:
        with _best_effort(), self._database.write() as conn:
            conn.execute(
                "UPDATE connected_devices SET last_seen_at = ? WHERE token_digest = ?",
                (at.isoformat(), token_digest),
            )
