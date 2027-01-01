# Differences on purpose

The TypeScript server differs from the Python one in these points, and a review does not report them. Everything else has to be the same. Only the keeper of the shared types (F2) adds a line, always with a reason.

## Reading text and numbers

- **`1000.0` as a token count** is accepted, Python refuses it. No agent prints it, and JavaScript cannot tell it from `1000`.
- **Half of a surrogate pair** in JSON is accepted, for Python it is not JSON. `JSON.parse` takes it, and no agent prints it.
- **A byte order mark before a line** of an agent gives a warning with the real shape of the line instead of `non_json`, because `trim()` removes the mark.
- **The character `\x1c`** at the end of a line stays, because `trim()` does not remove it.
- **`NaN` in JSON** is refused, because it is not JSON.
- **Whole numbers over 2^53** are refused as a count, because JavaScript would round them.
- **`\d` in a regular expression** means only 0 to 9, not the digits of other scripts.
- **Ids** are accepted only as 8-4-4-4-12 characters with hyphens, in small or capital letters. Python also takes them without hyphens or in braces. No page writes them so.
- **Times** have milliseconds, Python has microseconds. Nothing may depend on two events having different times: order by id.
- **The text of an error about wrong data** comes from Zod, not from Pydantic. Our own rules in it, such as `stop must be the latest stop`, keep their words, and all broken rules are named, not only the first.
- **The name in "No provider is configured as"** is always in single quotes. Python changes the quotes for a name with a quote in it.

The length of a text is not a difference: an emoji counts as one character in both. Use `countCharacters` and `textOf`, because `length` and `max` of Zod count it as two.

## The database

- **Starting schema:** one file without `inbox_items`, whose feature is gone, and without `sessions.pr_url`, which nothing writes. The API still answers `pr_url` with `null`, because the pages must not change during the move.
- **No try of an update on a copy of the database**, and no refusal of a database from a newer version. There is only one schema at the start. The first later migration adds both.

## The executor

- **`create` and `start` are two calls.** A function that decides in between, such as `may_start`, cannot be sent to another process.
- **The lines of a log come after an offset.** The executor keeps no position, so a new connection can go on.
- **The saved log is written before the transaction**, not inside it, because a flush blocks Node for too long.
- **The saved log is in `data/server/logs/<session>/`**, and the logs of checks are `data/server/check-logs/<run>/<commit>.log`. Both belong to the server. An agent can no longer change its own log.
- **The retention deletes that log together with the artifacts** of the session. If the node does not answer, only the artifacts wait.
- **The disk of the server has its own check for free space.** The check of the node no longer covers it.
- **Half a line at the end of a saved log is removed** when the log is opened or archived, also one that another container wrote. Order: cut the line, flush the file, then remove the marker.
- **The folder of the log is flushed** after the marker is renamed and before the line is written, and when the first line creates the log. Without this and the line above, a power cut can damage the log. Both are in [python-mistakes.md](./python-mistakes.md).

## Several computers

- **An executor is found by `node_id`**, although there is only one.
- **The number of runs at once is asked for a node**, and the queue counts only the runs of that node. The answer stays 3.
- **"Recovered" and "down" belong to a node.** One computer that does not answer must not hold up the others.
- **The recovery judges only sessions whose node has answered.** The others would fail as missing.
- **No call hands over a path of the executor.** It names a session, a check or a project, and a name inside the folder. Four calls keep a path, because the owner chose or sees it: `setFolder`, `lookAt`, the list of worktrees with the `worktree` of `clone`, and the folder that `look` shows.
- **`source_ref` of a session that starts from the copy of a project, or takes over a workspace, is the name of its branch.** Python writes the path of the folder. No page shows it, and nothing reads it after the start.
