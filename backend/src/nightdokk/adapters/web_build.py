from pathlib import Path

from nightdokk.adapters.host import LocalHost

_FRONTEND = Path(__file__).resolve().parents[4] / "frontend"


def build_product_pages(folder: Path) -> str | None:
    if not (_FRONTEND / "node_modules").is_dir():
        return "The site cannot be built because the frontend is not installed. Run npm run setup"
    build = ("npm", "--prefix", str(_FRONTEND), "run", "build", "--")
    done = LocalHost().run((*build, "--mode", "product", "--outDir", str(folder), "--emptyOutDir"))
    if done.exit_code == 0:
        return None
    lines = done.stderr.strip().splitlines() or ["no output"]
    return f"The site could not be built: {lines[-1]}"
