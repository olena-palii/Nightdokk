import json
import sqlite3
from datetime import datetime
from pathlib import Path
from uuid import NAMESPACE_URL, UUID, uuid5

from nightdokk.adapters.sqlite.database import Database
from nightdokk.core.models import ConfigSnapshot, Node, Project, ProjectTheme, SnapshotKind
from nightdokk.core.ports import (
    DuplicateProjectNameError,
    ProjectInUseError,
    ProjectNotFoundError,
    SnapshotNotFoundError,
)


def _row_to_project(row: sqlite3.Row) -> Project:
    worktrees_raw: str | None = row["worktrees_root"]
    return Project(
        id=UUID(str(row["id"])),
        name=str(row["name"]),
        repo_path=Path(str(row["repo_path"])),
        worktrees_root=Path(str(worktrees_raw)) if worktrees_raw is not None else None,
        default_branch=str(row["default_branch"]),
        theme=ProjectTheme.model_validate_json(str(row["theme_json"])),
        created_at=datetime.fromisoformat(str(row["created_at"])),
    )


def _parse_snapshot_kind(raw: str) -> SnapshotKind:
    if raw == "session":
        return "session"
    if raw == "orchestrator":
        return "orchestrator"
    raise ValueError(f"Invalid snapshot kind in SQLite: {raw!r}")


def _row_to_snapshot(row: sqlite3.Row) -> ConfigSnapshot:
    return ConfigSnapshot(
        id=UUID(str(row["id"])),
        kind=_parse_snapshot_kind(str(row["kind"])),
        sha256=str(row["sha256"]),
        payload_json=bytes(row["payload"]).decode(),
        created_at=datetime.fromisoformat(str(row["created_at"])),
    )


class SqliteNodeRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def save_heartbeat(self, node_id: UUID, online: bool, at: datetime) -> None:
        with self._database.write() as conn:
            conn.execute(
                "UPDATE nodes SET status = ?, last_heartbeat_at = ? WHERE id = ?",
                ("online" if online else "offline", at.isoformat(), str(node_id)),
            )

    def list_nodes(self) -> list[Node]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT id, name, transport, endpoint, capabilities_json, status,
                    last_heartbeat_at, created_at
                FROM nodes ORDER BY name
                """
            ).fetchall()
        nodes: list[Node] = []
        for row in rows:
            record = dict(row)
            endpoint = record.pop("endpoint")
            transport = {"kind": record["transport"]}
            if record["transport"] != "local" or endpoint is not None:
                transport["endpoint"] = endpoint
            record["transport"] = transport
            record["capabilities"] = json.loads(record.pop("capabilities_json"))
            nodes.append(Node.model_validate_json(json.dumps(record)))
        return nodes

    def register_local(self, now: datetime) -> UUID:
        node_id = uuid5(NAMESPACE_URL, "nightdokk:local-execution-node")
        with self._database.write() as conn:
            conn.execute(
                """
                INSERT INTO nodes (id, name, transport, capabilities_json, status, created_at)
                VALUES (?, 'local', 'local', '["cpu","xvfb"]', 'online', ?)
                ON CONFLICT(id) DO NOTHING
                """,
                (str(node_id), now.isoformat()),
            )
        return node_id


class SqliteProjectRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def create_project(self, project: Project) -> None:
        try:
            with self._database.write() as conn:
                conn.execute(
                    """
                    INSERT INTO projects (
                        id, name, repo_path, worktrees_root, default_branch, theme_json, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?);
                    """,
                    (
                        str(project.id),
                        project.name,
                        str(project.repo_path),
                        str(project.worktrees_root) if project.worktrees_root is not None else None,
                        project.default_branch,
                        project.theme.model_dump_json(exclude_none=True),
                        project.created_at.isoformat(),
                    ),
                )
        except sqlite3.IntegrityError as exc:
            if "projects.name" in str(exc):
                raise DuplicateProjectNameError(project.name) from exc
            raise

    def get_project(self, project_id: UUID) -> Project:
        with self._database.connect() as conn:
            row = conn.execute(
                """
                SELECT id, name, repo_path, worktrees_root, default_branch, theme_json, created_at
                FROM projects
                WHERE id = ?;
                """,
                (str(project_id),),
            ).fetchone()
        if row is None:
            raise ProjectNotFoundError(project_id)
        return _row_to_project(row)

    def list_projects(self) -> list[Project]:
        with self._database.connect() as conn:
            rows = conn.execute(
                """
                SELECT id, name, repo_path, worktrees_root, default_branch, theme_json, created_at
                FROM projects
                ORDER BY created_at ASC, name ASC;
                """
            ).fetchall()
        return [_row_to_project(row) for row in rows]

    def delete_project(self, project_id: UUID) -> None:
        try:
            with self._database.write() as conn:
                cursor = conn.execute(
                    "DELETE FROM projects WHERE id = ?;",
                    (str(project_id),),
                )
                if cursor.rowcount == 0:
                    raise ProjectNotFoundError(project_id)
        except sqlite3.IntegrityError as exc:
            if exc.sqlite_errorcode == sqlite3.SQLITE_CONSTRAINT_FOREIGNKEY:
                raise ProjectInUseError(project_id) from exc
            raise


class SqliteSnapshotRepository:
    def __init__(self, database: Database) -> None:
        self._database = database

    def save_or_get_snapshot(self, snapshot: ConfigSnapshot) -> ConfigSnapshot:
        with self._database.write() as conn:
            conn.execute(
                """
                INSERT INTO config_snapshots (id, kind, sha256, payload_json, created_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(sha256) DO NOTHING;
                """,
                (
                    str(snapshot.id),
                    snapshot.kind,
                    snapshot.sha256,
                    snapshot.payload_json,
                    snapshot.created_at.isoformat(),
                ),
            )
            row = conn.execute(
                """
                SELECT id, kind, sha256, CAST(payload_json AS BLOB) AS payload, created_at
                FROM config_snapshots
                WHERE sha256 = ?;
                """,
                (snapshot.sha256,),
            ).fetchone()
        if row is None:
            raise RuntimeError(f"Snapshot missing immediately after upsert: {snapshot.sha256}")
        return _row_to_snapshot(row)

    def get_snapshot(self, snapshot_id: UUID) -> ConfigSnapshot:
        with self._database.connect() as conn:
            row = conn.execute(
                """
                SELECT id, kind, sha256, CAST(payload_json AS BLOB) AS payload, created_at
                FROM config_snapshots
                WHERE id = ?;
                """,
                (str(snapshot_id),),
            ).fetchone()
        if row is None:
            raise SnapshotNotFoundError(snapshot_id)
        return _row_to_snapshot(row)
