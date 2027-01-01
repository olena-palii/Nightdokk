import shutil
from collections.abc import Callable
from pathlib import Path

from nightdokk.adapters.host import LocalHost
from nightdokk.core.ports import PageVersionReader

_FRONTEND = Path(__file__).resolve().parents[4] / "frontend"
_BUILT = Path("frontend/dist")


def newer_pages_for_devices(page_version: PageVersionReader | None) -> Path | None:
    page = None if page_version is None else page_version()
    return None if page is None else page.folder / _BUILT


def pages_of(
    installed: Path | None, folder: Path, build: Callable[[Path], str | None]
) -> str | None:
    if installed is None or not (installed / _BUILT / "index.html").is_file():
        return build(folder)
    try:
        shutil.copytree(installed / _BUILT, folder, dirs_exist_ok=True)
    except OSError as exc:
        return f"The site could not be copied: {exc}"
    return None


def build_pages(folder: Path, stopped: Callable[[], bool]) -> str | None:
    if not (_FRONTEND / "node_modules").is_dir():
        return "The site cannot be built because the frontend is not installed. Run npm run setup"
    build = ("npm", "--prefix", str(_FRONTEND), "run", "build", "--")
    options = ("--outDir", str(folder), "--emptyOutDir")
    done = LocalHost().run_until(stopped, (*build, *options))
    if done.exit_code == 0:
        return None
    lines = done.stderr.strip().splitlines() or ["no output"]
    return f"The site could not be built: {lines[-1]}"
