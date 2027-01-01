from collections.abc import Callable
from pathlib import Path

from nightdokk.adapters.host import LocalHost
from nightdokk.core.ports import PageVersionReader

_FRONTEND = Path(__file__).resolve().parents[4] / "frontend"
_BUILT = Path("frontend/dist")


def newer_pages_for_devices(page_version: PageVersionReader | None) -> Path | None:
    page = None if page_version is None else page_version()
    return None if page is None else page.folder / _BUILT


def built_site_of(installed: Path | None) -> Path | None:
    site = None if installed is None else installed / _BUILT
    return site if site is not None and (site / "index.html").is_file() else None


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
