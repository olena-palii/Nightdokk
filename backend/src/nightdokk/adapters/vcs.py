import re
import shutil
import stat
from collections.abc import Callable
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory

from nightdokk.adapters.git import CloneGit, Git
from nightdokk.core.forbidden import added_lines
from nightdokk.core.models import WorktreeInfo, WorktreeStatus
from nightdokk.core.ports import (
    AddedText,
    BranchAdditions,
    BranchMovedError,
    FetchedBranch,
    OffBranchError,
    VcsError,
)

_IGNORED_WORKTREE_MARKERS = ("locked", "prunable")


def _is_ignored_marker(line: str) -> bool:
    return any(
        line == marker or line.startswith(f"{marker} ") for marker in _IGNORED_WORKTREE_MARKERS
    )


def _parse_worktree_block(block: str) -> WorktreeInfo:
    wt_path: Path | None = None
    head_sha: str | None = None
    branch: str | None = None
    is_detached = False

    for line in block.splitlines():
        if line.startswith("worktree "):
            wt_path = Path(line[len("worktree ") :]).resolve()
        elif line.startswith("HEAD "):
            head_sha = line[len("HEAD ") :].strip()
        elif line.startswith("branch "):
            branch = line[len("branch ") :].strip().removeprefix("refs/heads/")
        elif line == "detached":
            is_detached = True
            branch = None
        elif line == "bare":
            raise VcsError("bare repositories are not supported")
        elif not _is_ignored_marker(line):
            raise VcsError(f"Unexpected git worktree porcelain line: {line!r}")

    if wt_path is None or head_sha is None:
        raise VcsError(f"Incomplete git worktree porcelain block: {block!r}")
    if not is_detached and branch is None:
        raise VcsError(f"Missing branch or detached marker in worktree block: {block!r}")
    return WorktreeInfo(path=wt_path, branch=branch, head_sha=head_sha)


def _is_missing_folder(path: Path) -> bool:
    try:
        return not stat.S_ISDIR(path.stat().st_mode)
    except (FileNotFoundError, NotADirectoryError):
        return True
    except OSError:
        return False


def _branch_tips(clone: CloneGit) -> dict[str, str]:
    tips: dict[str, str] = {}
    for line in clone.run("show-ref", ["--head"]).splitlines():
        sha, ref = line.split(" ", 1)
        if ref == "HEAD" or ref.startswith("refs/heads/"):
            tips[ref] = sha
    return tips


def _off_branch_report(
    clone: CloneGit, branch_ref: str, handed_over: str, outside: dict[str, str]
) -> str:
    tips = _branch_tips(clone)
    branch, tip = branch_ref.removeprefix("refs/heads/"), tips.get(branch_ref)
    known = [*tips.values(), *([handed_over] if handed_over else [])]
    clone.run("rev-list", ["--objects", "--quiet", *known])
    lines: list[str] = []
    if tip is None:
        lines.append(f"- The branch {branch} does not exist any more.")
    if handed_over and (tip is None or clone.run("rev-list", ["-1", handed_over, "--not", tip])):
        lines.append(f"- Commit {handed_over} was handed over before and is not on {branch}.")
    lines.extend(f"- Commit {sha} ({ref}) is not on {branch}." for ref, sha in outside.items())
    return "\n".join(lines)


_SEEN = "refs/seen/*"
_TARGET_REFS = "+refs/*:refs/seen/*"
_IDENTITY = re.compile(r"^(author|committer) (.*) <([^>]*)> \d+ [+-]\d{4}$")
_SHOW = [
    "log",
    "-1",
    "--format=",
    "--diff-merges=first-parent",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    "-M",
]

GitRun = Callable[[list[str]], str]


def _commit_texts(git: GitRun, sha: str) -> list[AddedText]:
    head, _, message = git(["cat-file", "commit", sha]).partition("\n\n")
    found = [AddedText(f"the message of commit {sha[:8]}", message.strip("\n"))]
    for line in head.split("\n"):
        if identity := _IDENTITY.match(line):
            role, name, email = identity.groups()
            found.append(AddedText(f"the {role} name of commit {sha[:8]}", name))
            found.append(AddedText(f"the {role} email of commit {sha[:8]}", email))
    return found


def _added_names(git: GitRun, sha: str) -> list[AddedText]:
    tokens = [token for token in git([*_SHOW, "--name-status", "-z", sha]).split("\0") if token]
    found: list[AddedText] = []
    index = 0
    while index < len(tokens):
        status = tokens[index]
        count = 2 if status[0] in "RC" else 1
        if status[0] in "ACR":
            name = tokens[index + count]
            found.append(AddedText(f"the name of {name} (commit {sha[:8]})", name))
        index += count + 1
    return found


def _added_text(git: GitRun, sha: str) -> list[AddedText]:
    patch = git([*_SHOW, "-p", "-U0", "--text", "--diff-filter=ACMRT", sha])
    return [
        AddedText(f"{path}:{number} (commit {sha[:8]})", text)
        for path, number, text in added_lines(patch)
    ]


def _additions(git: GitRun, tip: str) -> list[AddedText]:
    found: list[AddedText] = []
    for sha in git(["rev-list", tip, "--not", f"--glob={_SEEN}"]).split():
        found.extend(_commit_texts(git, sha))
        found.extend(_added_names(git, sha))
        found.extend(_added_text(git, sha))
    return found


class GitVcsAdapter:
    def __init__(self, git_binary: Path) -> None:
        self._git = Git(git_binary)

    def _run(self, args: list[str], cwd: Path) -> str:
        return self._git.run(args, cwd)

    def list_worktrees(self, repo_path: Path, worktrees_root: Path | None) -> list[WorktreeInfo]:
        if not repo_path.is_dir():
            raise VcsError(f"Repository path does not exist or is not a directory: {repo_path}")

        porcelain = self._run(["worktree", "list", "--porcelain"], repo_path)
        blocks = [block for block in porcelain.strip().split("\n\n") if block.strip()]
        listed = map(_parse_worktree_block, blocks)
        worktrees = [worktree for worktree in listed if not _is_missing_folder(worktree.path)]

        if worktrees_root is not None:
            seen_paths = {worktree.path for worktree in worktrees}
            worktrees.extend(self._checkouts_in(worktrees_root, seen_paths))
        return worktrees

    def worktree_statuses(
        self, repo_path: Path, worktrees_root: Path | None
    ) -> list[WorktreeStatus]:
        return [
            WorktreeStatus(
                path=worktree.path,
                branch=worktree.branch,
                head_sha=worktree.head_sha,
                is_dirty=bool(self._run(["status", "--porcelain"], worktree.path).strip()),
            )
            for worktree in self.list_worktrees(repo_path, worktrees_root)
        ]

    def _checkouts_in(self, worktrees_root: Path, seen_paths: set[Path]) -> list[WorktreeInfo]:
        if not worktrees_root.is_dir():
            raise VcsError(f"worktrees_root does not exist or is not a directory: {worktrees_root}")
        folders = dict.fromkeys(
            child.resolve() for child in sorted(worktrees_root.iterdir()) if child.is_dir()
        )
        return [
            self._checkout(folder)
            for folder in folders
            if folder not in seen_paths and (folder / ".git").exists()
        ]

    def _checkout(self, path: Path) -> WorktreeInfo:
        output = self._run(["rev-parse", "HEAD", "--abbrev-ref", "HEAD"], path)
        head_sha, _, branch = output.strip().partition("\n")
        return WorktreeInfo(
            path=path, branch=None if branch == "HEAD" else branch, head_sha=head_sha
        )

    def _clone(self, source_path: Path, target_dir: Path, *options: str) -> None:
        if target_dir.exists():
            raise VcsError(f"Target workspace already exists: {target_dir}")
        target_dir.parent.mkdir(parents=True, exist_ok=True)
        clone = ["clone", "--local", "--no-hardlinks", "--dissociate", *options]
        self._run([*clone, str(source_path), str(target_dir)], target_dir.parent)
        self._run(["config", "remote.origin.pushurl", "DISABLED"], target_dir)

    def create_isolated_clone(self, source_path: Path, branch_name: str, target_dir: Path) -> None:
        self._clone(source_path, target_dir)
        self._run(["checkout", "-b", branch_name], target_dir)

    def clone_commit(self, source_path: Path, commit: str, target_dir: Path) -> None:
        self._clone(source_path, target_dir, "--no-checkout")
        self._git.check_out_agent_commit(target_dir, commit)

    def has_uncommitted_changes(self, clone: Path) -> bool:
        with self._git.agent_clone(clone) as agent:
            return bool(agent.uncommitted_changes().strip())

    def _has_commit(self, repo: Path, sha: str) -> bool:
        try:
            return bool(self._run(["for-each-ref", "--count=1", "--contains", sha], repo))
        except VcsError:
            return False

    def fetch_branch(
        self, target_repo: Path, source_clone: Path, branch_name: str, checked: str | None = None
    ) -> FetchedBranch:
        with self._git.agent_clone(source_clone) as clone:
            tips = _branch_tips(clone)
            branch_ref = f"refs/heads/{branch_name}"
            if branch_ref not in tips:
                error = VcsError(f"Branch {branch_name} does not exist in {source_clone}")
                raise self._explained(error, target_repo, clone, branch_ref)
            if checked not in (None, tips[branch_ref]):
                raise BranchMovedError(f"Branch {branch_name} changed after it was checked")
            changed = not self._has_commit(target_repo, tips[branch_ref])
            if changed:
                fetch = [
                    "fetch",
                    "--no-tags",
                    "--no-prune",
                    "--no-recurse-submodules",
                    "--no-write-fetch-head",
                    str(clone.repository),
                    f"{tips[branch_ref]}:{branch_ref}",
                ]
                try:
                    self._run(fetch, target_repo)
                except VcsError as exc:
                    raise self._explained(exc, target_repo, clone, branch_ref) from exc
            missing = [ref for ref, sha in tips.items() if not self._has_commit(target_repo, sha)]
            if missing:
                error = VcsError(
                    f"{source_clone} has commits outside {branch_name} that were not fetched: "
                    f"{', '.join(missing)}"
                )
                raise self._explained(error, target_repo, clone, branch_ref)
        return FetchedBranch(changed=changed, head=tips[branch_ref])

    def _explained(
        self, error: VcsError, target_repo: Path, clone: CloneGit, branch_ref: str
    ) -> VcsError | OffBranchError:
        place = ["for-each-ref", "--format=%(objectname) %(worktreepath)", branch_ref]
        handed_over, _, checked_out_in = self._run(place, target_repo).strip().partition(" ")
        if checked_out_in:
            return error
        tips = _branch_tips(clone)
        outside: dict[str, str] = {}
        if branch_ref not in tips or self._has_commit(target_repo, tips[branch_ref]):
            outside = {
                ref: sha for ref, sha in tips.items() if not self._has_commit(target_repo, sha)
            }
        try:
            report = _off_branch_report(clone, branch_ref, handed_over, outside)
        except VcsError:
            return error
        return OffBranchError(report) if report else error

    def added_by_branch(
        self, target_repo: Path, source_clone: Path, branch_name: str
    ) -> BranchAdditions:
        with self._git.agent_clone(source_clone) as clone:
            tip = _branch_tips(clone).get(f"refs/heads/{branch_name}")
            if tip is None:
                error = VcsError(f"Branch {branch_name} does not exist in {source_clone}")
                raise self._explained(error, target_repo, clone, f"refs/heads/{branch_name}")
            if self._has_commit(target_repo, tip):
                return BranchAdditions(tip, ())
            with TemporaryDirectory(prefix="nightdokk-quarantine-") as directory:
                scratch = Path(directory) / "scratch.git"
                self._borrow_objects(target_repo, scratch)

                def git(args: list[str]) -> str:
                    return self._git.run_in_scratch(scratch, args)

                git(["fetch", "--quiet", "--no-tags", str(target_repo), _TARGET_REFS])
                new = f"refs/heads/{branch_name}:refs/new/tip"
                git(["fetch", "--quiet", "--no-tags", str(clone.repository), new])
                return BranchAdditions(tip, tuple(_additions(git, tip)))

    def _borrow_objects(self, target_repo: Path, scratch: Path) -> None:
        object_format = self._run(["rev-parse", "--show-object-format"], target_repo).strip()
        init = ["init", "--bare", "--quiet", f"--object-format={object_format}", str(scratch)]
        self._run(init, scratch.parent)
        common = self._run(["rev-parse", "--path-format=absolute", "--git-common-dir"], target_repo)
        alternates = scratch / "objects" / "info" / "alternates"
        alternates.write_text(f"{Path(common.strip()) / 'objects'}\n", encoding="utf-8")

    def remove_workspace(self, workspace_dir: Path) -> None:
        if not (workspace_dir / ".git").is_dir():
            raise VcsError(f"Refusing to remove non-isolated workspace: {workspace_dir}")
        with self._git.agent_clone(workspace_dir) as clone:
            push_url = clone.setting("remote.origin.pushurl")
        if push_url != "DISABLED":
            raise VcsError(
                f"Refusing to remove workspace without remote.origin.pushurl=DISABLED: "
                f"{workspace_dir}"
            )
        shutil.rmtree(workspace_dir)

    def remote_url(self, repo_path: Path) -> str | None:
        if "origin" not in self._run(["remote"], repo_path).split():
            return None
        return self._run(["remote", "get-url", "origin"], repo_path).strip()

    def list_files(self, repo_path: Path) -> list[PurePosixPath]:
        listing = self._run(
            ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"],
            repo_path,
        )
        return [
            PurePosixPath(name)
            for name in listing.split("\0")
            if name and (repo_path / name).is_file()
        ]
