import ast
import json
import re
import sqlite3
import sys
from collections.abc import Iterable, Iterator
from contextlib import closing
from itertools import chain
from pathlib import Path

ROUTE_METHODS = ("get", "post", "put", "delete", "patch")
SETTING = re.compile(r"NIGHTDOKK_[A-Z_]+")
NOT_LISTED = ("__init__", "__all__", "_logger", "model_config", "__pydantic_config__")
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)
CHECK = re.compile(r"\bCHECK\s*\(", re.IGNORECASE)

Entry = tuple[str, str]
Function = ast.FunctionDef | ast.AsyncFunctionDef


def last_name(node: ast.expr) -> str:
    if isinstance(node, ast.Call):
        return last_name(node.func)
    if isinstance(node, ast.Starred):
        return last_name(node.value)
    if isinstance(node, ast.Attribute):
        return node.attr
    return node.id if isinstance(node, ast.Name) else ast.unparse(node)


def assigned(node: ast.stmt) -> list[str]:
    if isinstance(node, ast.Assign):
        targets = node.targets
    elif isinstance(node, ast.AnnAssign):
        targets = [node.target]
    elif isinstance(node, ast.TypeAlias):
        targets = [node.name]
    else:
        return []
    names = [name for target in targets for name in ast.walk(target) if isinstance(name, ast.Name)]
    return [name.id for name in names]


def own_statements(nodes: Iterable[ast.AST]) -> Iterator[ast.stmt]:
    for node in nodes:
        if isinstance(node, ast.stmt):
            yield node
        if not isinstance(node, (*FUNCTIONS, ast.ClassDef, ast.expr)):
            yield from own_statements(ast.iter_child_nodes(node))


def is_constant(node: ast.stmt, owner: ast.ClassDef | None) -> bool:
    if owner is None:
        return True
    return isinstance(node, ast.Assign) and not any(
        "Enum" in last_name(base) for base in owner.bases
    )


def definitions(body: list[ast.stmt], inside: ast.ClassDef | None = None) -> Iterator[Entry]:
    owner = f"{inside.name}." if inside else ""
    for node in own_statements(body):
        if isinstance(node, FUNCTIONS) and node.name not in NOT_LISTED:
            yield "function", f"{owner}{node.name}"
        elif isinstance(node, ast.ClassDef):
            yield "class", f"{owner}{node.name}"
            yield from definitions(node.body, node)
        elif is_constant(node, inside):
            names = [name for name in assigned(node) if name not in NOT_LISTED]
            yield from (("constant", f"{owner}{name}") for name in names)


def tests(tree: ast.Module) -> Iterator[Entry]:
    for node in ast.walk(tree):
        if isinstance(node, FUNCTIONS) and node.name.startswith("test_"):
            yield "test", node.name
    for node in tree.body:
        if isinstance(node, ast.Assign) and ast.unparse(node.value).endswith(".TestCase"):
            yield from (("test", name) for name in assigned(node))


def router_prefix(function: Function) -> str:
    for node in ast.walk(function):
        if isinstance(node, ast.Call) and last_name(node.func) == "APIRouter":
            given = [word.value for word in node.keywords if word.arg == "prefix"]
            return str(ast.literal_eval(given[0])) if given else ""
    return ""


def router_prefixes(functions: list[Function]) -> dict[str, str]:
    prefixes = {function.name: router_prefix(function) for function in functions}
    for function in functions:
        for node in ast.walk(function):
            if isinstance(node, ast.Call) and last_name(node.func) == "include_router":
                inner = last_name(node.args[0])
                prefixes[inner] = prefixes.get(inner) or prefixes[function.name]
    return prefixes


def declared_routes(handler: Function) -> Iterator[tuple[str, str]]:
    for call in handler.decorator_list:
        if isinstance(call, ast.Call) and last_name(call.func) in ROUTE_METHODS:
            yield last_name(call.func).upper(), str(ast.literal_eval(call.args[0]))


def routes(tree: ast.Module) -> Iterator[Entry]:
    functions = [node for node in tree.body if isinstance(node, FUNCTIONS)]
    prefixes = router_prefixes(functions)
    for function in functions:
        handlers = [node for node in ast.walk(function) if isinstance(node, FUNCTIONS)]
        for method, path in chain.from_iterable(map(declared_routes, handlers)):
            yield "route", f"{method} {prefixes[function.name]}{path}"


def settings(tree: ast.Module) -> Iterator[Entry]:
    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and SETTING.fullmatch(str(node.value)):
            yield "setting", str(node.value)


def jobs(tree: ast.Module) -> Iterator[Entry]:
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and last_name(node.func) == "Jobs":
            yield from (("job", f"job {word.arg}") for word in node.keywords)
        if isinstance(node, ast.Assign) and assigned(node) == ["beside"]:
            loops = node.value.elts if isinstance(node.value, ast.Tuple) else [node.value]
            yield from (("job", f"job {last_name(loop)}") for loop in loops)


def read_source(path: Path, is_test: bool) -> list[Entry]:
    tree = ast.parse(path.read_text(encoding="utf-8"), str(path))
    if is_test:
        found = list(tests(tree))
    else:
        found = [*definitions(tree.body), *routes(tree), *settings(tree), *jobs(tree)]
    return found or ([("file", "the file itself")] if tree.body else [])


def closing_bracket(text: str, start: int) -> int:
    depth = 0
    for index in range(start, len(text)):
        depth += {"(": 1, ")": -1}.get(text[index], 0)
        if depth == 0:
            return index + 1
    return len(text)


def read_tables(connection: sqlite3.Connection) -> Iterator[Entry]:
    query = "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL"
    for kind, name, table, sql in connection.execute(f"{query} AND name NOT LIKE 'sqlite_%'"):
        if kind != "table":
            yield "database", f"{table} {kind} {name}"
            continue
        yield "database", table
        for column in connection.execute("SELECT name FROM pragma_table_info(?)", (table,)):
            yield "database", f"{table}.{column[0]}"
        unique = "SELECT name, origin FROM pragma_index_list(?) WHERE origin != 'c'"
        for index, origin in connection.execute(unique, (table,)).fetchall():
            columns = connection.execute("SELECT name FROM pragma_index_info(?)", (index,))
            word = "PRIMARY KEY" if origin == "pk" else "UNIQUE"
            yield "database", f"{table} {word} ({', '.join(name for (name,) in columns)})"
        for check in CHECK.finditer(sql):
            condition = sql[check.end() - 1 : closing_bracket(sql, check.end() - 1)]
            yield "database", f"{table} CHECK {' '.join(condition.split())}"


def read_rows(connection: sqlite3.Connection) -> Iterator[Entry]:
    tables = [name for _, name in read_tables(connection) if name.isidentifier()]
    connection.row_factory = sqlite3.Row
    for table in tables:
        everything = f'SELECT * FROM "{table}"'  # noqa: S608
        for row in connection.execute(everything):
            yield "database", f"{table} starts with {json.dumps(dict(row), default=str)}"


def read_database(path: Path) -> list[Entry]:
    migrations = [path]
    if path.name == "schema.sql":
        package = path.parents[2]
        migrations = sorted(package.rglob("migrations/*.sql"), key=lambda file: file.name)
    with closing(sqlite3.connect(":memory:")) as schema, closing(sqlite3.connect(":memory:")) as db:
        schema.executescript(path.read_text(encoding="utf-8"))
        for file in migrations:
            db.executescript(file.read_text(encoding="utf-8"))
        return [*read_tables(schema), *read_rows(db)]


def read(root: Path, name: str) -> list[Entry]:
    path = root / name
    is_test = name.startswith("backend/tests/") or path.name.startswith("test_")
    found = read_database(path) if path.suffix == ".sql" else read_source(path, is_test)
    return list(dict.fromkeys(found))


print(json.dumps({name: read(Path(sys.argv[1]), name) for name in sys.argv[2:]}))
