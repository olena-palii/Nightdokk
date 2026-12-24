import ast
import json
import sys
from pathlib import Path

import grimp

PACKAGES = ("nightdokk", "repo_checks")
SOURCE = Path("backend/src")


def is_ours(module: str) -> bool:
    return any(module == package or module.startswith(f"{package}.") for package in PACKAGES)


def module_file(graph_root: Path, module: str) -> str:
    relative = Path(*module.split("."))
    as_file = graph_root / relative.with_suffix(".py")
    target = as_file if as_file.exists() else graph_root / relative / "__init__.py"
    return (SOURCE / target.relative_to(graph_root)).as_posix()


def imported_names(file: Path) -> dict[int, list[str]]:
    tree = ast.parse(file.read_text(encoding="utf-8"))
    return {
        node.lineno: [alias.name for alias in node.names]
        for node in ast.walk(tree)
        if isinstance(node, ast.ImportFrom)
    }


def main() -> None:
    graph_root = Path("src").resolve()
    graph = grimp.build_graph(*PACKAGES, include_external_packages=True, cache_dir=None)
    edges = []
    for importer in sorted(m for m in graph.modules if is_ours(m)):
        importer_file = module_file(graph_root, importer)
        names = imported_names(Path(importer_file).relative_to(SOURCE.parent))
        for imported in sorted(graph.find_modules_directly_imported_by(importer)):
            target = (
                {"toFile": module_file(graph_root, imported)}
                if is_ours(imported)
                else {"toPackage": imported}
            )
            for detail in graph.get_import_details(importer=importer, imported=imported):
                edges.append(
                    {
                        "file": importer_file,
                        **target,
                        "line": detail["line_number"],
                        "specifier": imported,
                        "names": names.get(detail["line_number"], []),
                    }
                )
    json.dump(edges, sys.stdout)


if __name__ == "__main__":
    main()
