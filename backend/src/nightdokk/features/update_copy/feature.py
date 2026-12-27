import argparse
import sys
from collections.abc import Callable
from pathlib import Path

from nightdokk.features.update_copy.sqlite import UpdateCopy


def refuse_unfinished_restore(database: Path) -> None:
    UpdateCopy(database).refuse_unfinished_restore()


def run(options: list[str], database: Path, lock: Callable[[Path], None]) -> int:
    parser = argparse.ArgumentParser(prog="nightdokk update-copy")
    parser.add_argument("action", choices=("make", "restore"))
    arguments = parser.parse_args(options)
    copy = UpdateCopy(database)
    try:
        lock(database)
        if arguments.action == "make":
            copy.make()
        elif copy.restore():
            print("restored")
        else:
            print("kept")
    except (OSError, RuntimeError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0
