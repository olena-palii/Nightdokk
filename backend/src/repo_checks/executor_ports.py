import ast
import dataclasses
import inspect
from collections.abc import Callable, Iterable, Iterator, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum
from pathlib import Path
from types import UnionType
from typing import (
    Annotated,
    Any,
    Literal,
    TypeAliasType,
    TypeGuard,
    Union,
    get_args,
    get_origin,
    get_type_hints,
)
from uuid import UUID

from pydantic import BaseModel

from nightdokk.executor.fields import Message
from nightdokk.executor.git_messages import Place, ProjectPlace
from nightdokk.executor.messages import METHODS, Method, Nothing

type Fields = dict[str, Any]
type Renamed = Mapping[str, str | tuple[str, ...]]


@dataclass(frozen=True)
class NotSent:
    of_port: object
    why: str


@dataclass(frozen=True)
class Differs:
    renamed: Renamed = field(default_factory=dict[str, str | tuple[str, ...]])
    left_out: Mapping[str, NotSent] = field(default_factory=dict[str, NotSent])
    added: Mapping[str, str] = field(default_factory=dict[str, str])
    also_null: Mapping[str, str] = field(default_factory=dict[str, str])


@dataclass(frozen=True)
class Sent:
    method: str
    params: Differs = field(default_factory=Differs)
    answer: str | NotSent | None = None
    lines: str | None = None


@dataclass(frozen=True)
class Table:
    ports: Mapping[type, Mapping[str, Sent]]
    structures: Mapping[tuple[type, type], Differs]
    without_a_port: Mapping[str, str]
    stay_out: Mapping[str, tuple[str, ...]]


_EVERYWHERE = {
    "is_stopped": NotSent(Callable[[], bool], "It becomes a cancel"),
    "node_id": NotSent(UUID, "One connection belongs to one node"),
}
_OWN_PATH = "path on the computer of this executor"
_COLLECTIONS = (tuple, list, frozenset, set, Iterable, Sequence, Iterator)
_LEAVES: Mapping[object, tuple[object, ...]] = {
    str: (str,),
    int: (int,),
    bool: (bool,),
    bytes: (bytes,),
    UUID: (UUID, Place),
    datetime: (str,),
    Path: (Place, ProjectPlace, UUID),
}


def _plain(annotation: Any) -> Any:
    if isinstance(annotation, TypeAliasType):
        return _plain(annotation.__value__)
    if get_origin(annotation) is Annotated:
        return _plain(get_args(annotation)[0])
    return annotation


def _without_none(annotation: Any) -> tuple[Any, bool]:
    plain = _plain(annotation)
    if get_origin(plain) not in (Union, UnionType):
        return plain, False
    rest = [each for each in get_args(plain) if each is not type(None)]
    has_none = len(rest) < len(get_args(plain))
    return (_plain(rest[0]) if len(rest) == 1 else plain), has_none


def _items(annotation: Any) -> Any | None:
    origin, inside = get_origin(annotation), get_args(annotation)
    if origin not in _COLLECTIONS or (origin is tuple and inside[1:] != (...,)):
        return None
    return inside[0]


def _choices(annotation: Any) -> set[object] | None:
    if isinstance(annotation, type) and issubclass(annotation, StrEnum):
        return {each.value for each in annotation}
    return set(get_args(annotation)) if get_origin(annotation) is Literal else None


def _is_class(annotation: Any) -> TypeGuard[type[object]]:
    return isinstance(annotation, type)


def _fields(annotation: Any) -> Fields | None:
    if not _is_class(annotation):
        return None
    if issubclass(annotation, BaseModel):
        return {name: each.annotation for name, each in annotation.model_fields.items()}
    if dataclasses.is_dataclass(annotation):
        hints = get_type_hints(annotation)
        return {each.name: hints[each.name] for each in dataclasses.fields(annotation)}
    return None


def _is_message(annotation: Any) -> TypeGuard[type[Message]]:
    return isinstance(annotation, type) and issubclass(annotation, Message)


def _shown(annotation: Any) -> str:
    return annotation.__name__ if isinstance(annotation, type) else str(annotation)


def _expanded(of_port: Fields, renamed: Renamed, sent: Fields) -> list[tuple[str, Any]]:
    found: list[tuple[str, Any]] = []
    for name, annotation in of_port.items():
        inside = None if name in sent or name in renamed else _fields(_plain(annotation))
        found += [(name, annotation)] if inside is None else _expanded(inside, renamed, sent)
    return found


def _changed(where: str, annotation: Any, expected: NotSent) -> list[str]:
    if _plain(annotation) == expected.of_port:
        return []
    return [f"{where}: the port has {_shown(annotation)} now. {expected.why}"]


def _targets(name: str, annotation: Any, renamed: Renamed) -> list[tuple[str, Any]]:
    target = renamed.get(name, name)
    if isinstance(target, str):
        return [(target, annotation)]
    kinds = get_args(_plain(annotation))
    return list(zip(target, kinds, strict=True)) if len(kinds) == len(target) else []


class _Comparison:
    def __init__(self, table: Table) -> None:
        self._table = table
        self._methods = {each.name: each for each in METHODS}
        self._used: set[object] = set()

    def value(self, where: str, of_port: Any, sent: Any) -> list[str]:
        (port, may_be_none), (message, takes_none) = _without_none(of_port), _without_none(sent)
        if may_be_none != takes_none:
            return [f"{where}: only the {'port' if may_be_none else 'message'} may be null"]
        items = _items(port), _items(message)
        if None not in items:
            return self.value(f"{where}[]", *items)
        choices = _choices(port)
        if choices is not None and choices == _choices(message):
            return []
        if message in _LEAVES.get(port, ()):
            return []
        if _fields(port) is not None and _is_message(message):
            return self.structure(where, port, message)
        return [f"{where}: the port has {_shown(port)}, the message has {_shown(message)}"]

    def structure(self, where: str, port: type, message: type[Message]) -> list[str]:
        self._used.add((port, message))
        differs = self._table.structures.get((port, message), Differs())
        return self.fields(where, _fields(port) or {}, message, differs)

    def fields(
        self, where: str, of_port: Fields, message: type[Message], differs: Differs
    ) -> list[str]:
        given = _expanded(of_port, differs.renamed, _fields(message) or {})
        known = {*of_port, *(name for name, _ in given)}
        problems = [
            f"{where}: the table names {name}, the port does not have it"
            for name in [*differs.left_out, *differs.renamed, *differs.also_null]
            if name not in known
        ]
        filled = set(differs.added)
        left_out = {**_EVERYWHERE, **differs.left_out}
        for name, annotation in given:
            if name in left_out:
                problems += _changed(f"{where}.{name}", annotation, left_out[name])
                continue
            kinds = annotation | None if name in differs.also_null else annotation
            for target, kind in _targets(name, kinds, differs.renamed):
                if target in filled:
                    problems.append(f"{where}.{name}: the field {target} has a value already")
                filled.add(target)
                problems += self._field(f"{where}.{name}", kind, message, target)
        names = message.model_fields.keys()
        problems += [f"{where}: nothing fills the field {name}" for name in names - filled]
        gone = differs.added.keys() - names
        return [*problems, *(f"{where}: {message.__name__} has no {name}" for name in gone)]

    def _field(self, where: str, kind: Any, message: type[Message], name: str) -> list[str]:
        found = message.model_fields.get(name)
        if found is None:
            return [f"{where}: {message.__name__} has no field {name}"]
        says_path = _OWN_PATH in (found.description or "")
        if says_path and (_plain(kind), found.annotation) == (Path, str):
            return []
        return self.value(where, kind, found.annotation)

    def _answer(self, where: str, returned: Any, sent: Sent, method: Method[Any, Any]) -> list[str]:
        if isinstance(sent.answer, NotSent):
            return _changed(where, returned, sent.answer)
        if method.line is not None and sent.lines is None:
            return self.value(where, _items(returned), method.line)
        if method.sends is not None and returned in (str, Iterator[str]):
            return []
        result: type[Message] = method.result
        if returned is type(None):
            return [] if result is Nothing else [f"{where}: the port returns nothing"]
        if sent.answer is None and _fields(returned) is not None:
            return self.structure(where, returned, result)
        names = list(result.model_fields) if sent.answer is None else [sent.answer]
        if len(names) != 1:
            return [f"{where}: {result.__name__} needs exactly one field for the answer"]
        return self._field(where, returned, result, names[0])

    def _lines(self, where: str, returned: Any, sent: Sent, method: Method[Any, Any]) -> list[str]:
        if sent.lines is None:
            return []
        lines = (_fields(returned) or {}).get(sent.lines)
        return self.value(where, _items(lines), method.line)

    def method(self, port: type, name: str, sent: Sent) -> list[str]:
        where = f"{port.__name__}.{name}"
        method = self._methods.get(sent.method)
        if method is None:
            return [f"{where}: there is no message {sent.method}"]
        self._used.add(sent.method)
        hints = get_type_hints(getattr(port, name))
        returned = _plain(hints.pop("return"))
        return [
            *self.fields(where, hints, method.params, sent.params),
            *self._answer(f"{where} answer", returned, sent, method),
            *self._lines(f"{where} lines", returned, sent, method),
        ]

    def unused(self) -> list[str]:
        alone = self._methods.keys() - self._used - self._table.without_a_port.keys()
        needless = self._table.without_a_port.keys() - (self._methods.keys() - self._used)
        pairs = self._table.structures.keys() - self._used
        return [
            *(f"{name}: no method of a port uses this message" for name in alone),
            *(f"{name}: the table says that no port uses it, which is not so" for name in needless),
            *(f"{port.__name__} is never compared with {sent.__name__}" for port, sent in pairs),
        ]


def _methods_of(port: type) -> set[str]:
    values = {name for name in inspect.get_annotations(port) if not name.startswith("_")}
    return values | {
        name
        for name, each in vars(port).items()
        if not name.startswith("_") and (callable(each) or isinstance(each, property))
    }


def _name_of(base: ast.expr) -> str | None:
    if isinstance(base, ast.Subscript):
        return _name_of(base.value)
    if isinstance(base, ast.Attribute):
        return base.attr
    return base.id if isinstance(base, ast.Name) else None


def port_names(package: Path) -> set[str]:
    return {
        node.name
        for path in package.rglob("*.py")
        for node in ast.walk(ast.parse(path.read_text(encoding="utf-8")))
        if isinstance(node, ast.ClassDef)
        and any(_name_of(base) == "Protocol" for base in node.bases)
    }


def _list_problems(table: Table, names: set[str]) -> list[str]:
    sent = {port.__name__ for port in table.ports}
    stay_out = {name for each in table.stay_out.values() for name in each}
    unknown, gone = names - sent - stay_out, (sent | stay_out) - names
    return [
        *(f"{name}: send its methods, or say why not" for name in unknown),
        *(f"{name}: the table names it, but there is no such port" for name in gone),
        *(f"{name}: the table has it twice" for name in sent & stay_out),
    ]


def find_problems(table: Table, names: set[str]) -> list[str]:
    comparison = _Comparison(table)
    problems = _list_problems(table, names)
    for port, methods in table.ports.items():
        found = _methods_of(port)
        silent, gone = found - methods.keys(), methods.keys() - found
        problems += [f"{port.__name__}.{name}: it has no message" for name in silent]
        problems += [f"{port.__name__}.{name}: no such method" for name in gone]
        for name in found & methods.keys():
            problems += comparison.method(port, name, methods[name])
    return sorted([*problems, *comparison.unused()])
