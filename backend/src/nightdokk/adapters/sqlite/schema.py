import re
import sqlite3
from collections.abc import Iterator, Sequence
from contextlib import closing
from pathlib import Path

from nightdokk.adapters.sqlite.database import (
    apply_migrations,
    migration_directories,
    migration_files,
)

SCHEMA_FILE = Path(__file__).with_name("schema.sql")
_LEXEME_RE = re.compile(
    r"""'(?:''|[^'])*' | "(?:""|[^"])*" | `(?:``|[^`])*` | \[[^\]]*\]
    | (?P<gap> (?: \s | --[^\n]* | /\*.*?\*/ )+ )
    | .""",
    re.VERBOSE | re.DOTALL,
)


def dump_schema(directories: Sequence[Path] | None = None) -> str:
    if directories is None:
        directories = migration_directories()
    with closing(sqlite3.connect(":memory:")) as conn:
        conn.execute("PRAGMA foreign_keys = ON;")
        apply_migrations(conn, migration_files(directories))
        rows = conn.execute(
            """
            SELECT type, sql FROM sqlite_master
            WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'
            ORDER BY tbl_name, type != 'table', type, name;
            """
        ).fetchall()
    return "\n\n".join(f"{_normalize(str(sql), str(kind))};" for kind, sql in rows) + "\n"


def _lexemes(sql: str) -> Iterator[tuple[str, bool]]:
    spaced = False
    for match in _LEXEME_RE.finditer(sql):
        if match.group("gap") is not None:
            spaced = True
            continue
        yield match.group(), spaced
        spaced = False


def _normalize(sql: str, kind: str) -> str:
    text = ""
    depth = 0
    for lexeme, spaced in _lexemes(sql):
        if lexeme == ")":
            depth -= 1
        if kind == "table" and lexeme == ")" and depth == 0:
            text += "\n"
        elif spaced and lexeme not in (")", ",", ";") and not text.endswith(("(", " ", "\n")):
            text += " "
        text += lexeme
        if lexeme == "(":
            depth += 1
        text += _line_break(kind, lexeme, depth)
    return text


def _line_break(kind: str, lexeme: str, depth: int) -> str:
    if kind == "table" and depth == 1 and lexeme in ("(", ","):
        return "\n    "
    if kind == "trigger" and lexeme == ";":
        return "\n"
    return ""


if __name__ == "__main__":
    SCHEMA_FILE.write_text(dump_schema(), encoding="utf-8")
