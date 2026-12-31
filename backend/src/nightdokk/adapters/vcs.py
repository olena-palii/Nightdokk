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


def _tip_of(tips: dict[str, str], branch_name: str, source_clone: Path) -> str:
    tip = tips.get(f"refs/heads/{branch_name}")
    if tip is not None:
        return tip
    if "HEAD" in tips:
        raise OffBranchError(
            f"- The branch {branch_name} does not exist any more. "
            f"The work that is checked out is commit {tips['HEAD']}."
        )
    raise VcsError(f"Branch {branch_name} does not exist in {source_clone}")


def _require_readable_history(clone: CloneGit, tip: str, known: str) -> None:
    clone.run("log", ["--format=%H", tip, "--not", known])


def _has_more_than(clone: CloneGit, commit: str, tip: str) -> bool:
    _require_readable_history(clone, tip, commit)
    return bool(clone.run("log", ["-1", "--format=%H", commit, "--not", tip]).strip())


def _outside_report(branch_name: str, outside: dict[str, str]) -> list[str]:
    places: dict[str, list[str]] = {}
    for ref, sha in outside.items():
        places.setdefault(sha, []).append(ref)
    return [
        f"- Commit {sha} ({', '.join(refs)}) is not on the branch {branch_name}."
        for sha, refs in places.items()
    ]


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
            tip = _tip_of(tips, branch_name, source_clone)
            branch_ref = f"refs/heads/{branch_name}"
            if checked not in (None, tip):
                raise BranchMovedError(f"Branch {branch_name} changed after it was checked")
            changed = not self._has_commit(target_repo, tip)
            dropped = self._dropped_commit(target_repo, clone, branch_ref, tip) if changed else None
            if changed and dropped is None:
                self._run(
                    [
                        "fetch",
                        "--no-tags",
                        "--no-prune",
                        "--no-recurse-submodules",
                        "--no-write-fetch-head",
                        str(clone.repository),
                        f"{tip}:{branch_ref}",
                    ],
                    target_repo,
                )
            missing = {
                ref: sha for ref, sha in tips.items() if not self._has_commit(target_repo, sha)
            }
            outside = {ref: sha for ref, sha in missing.items() if _has_more_than(clone, sha, tip)}
        if dropped is None and len(outside) < len(missing):
            raise VcsError(
                f"{source_clone} has commits that were not fetched: {', '.join(missing)}"
            )
        report = _outside_report(branch_name, outside)
        if dropped is not None:
            report.insert(
                0,
                f"- Commit {dropped} was handed over before and is no longer on the branch "
                f"{branch_name}.",
            )
        if report:
            raise OffBranchError("\n".join(report))
        return FetchedBranch(changed=changed, head=tip)

    def _dropped_commit(
        self, target_repo: Path, clone: CloneGit, branch_ref: str, tip: str
    ) -> str | None:
        fetched = self._run(["for-each-ref", "--format=%(objectname)", branch_ref], target_repo)
        handed_over = fetched.strip()
        try:
            dropped = bool(handed_over) and _has_more_than(clone, handed_over, tip)
        except VcsError:
            return None
        return handed_over if dropped else None

    def added_by_branch(
        self, target_repo: Path, source_clone: Path, branch_name: str
    ) -> BranchAdditions:
        with self._git.agent_clone(source_clone) as clone:
            tip = _tip_of(_branch_tips(clone), branch_name, source_clone)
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
