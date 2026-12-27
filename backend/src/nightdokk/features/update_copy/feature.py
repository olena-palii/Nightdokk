import argparse
import sys
from collections.abc import Callable
from pathlib import Path

from nightdokk.features.update_copy.sqlite import UpdateCopy


def run(options: list[str], database: Path, lock: Callable[[Path], None]) -> int:
    parser = argparse.ArgumentParser(prog="nightdokk update-copy")
    actions = parser.add_subparsers(dest="action", required=True)
    for action in ("make", "restore"):
        actions.add_parser(action).add_argument("--copy", type=Path, required=True)
    actions.choices["restore"].add_argument("--replaced", type=Path, required=True)
    arguments = parser.parse_args(options)
    copy = UpdateCopy(database, arguments.copy.resolve())
    try:
        lock(database)
        if arguments.action == "make":
            copy.make()
        elif copy.restore(arguments.replaced.resolve()):
            print("restored")
        else:
            print("kept")
    except (OSError, RuntimeError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0
