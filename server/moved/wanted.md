# Differences on purpose

The TypeScript server differs from the Python one in these points, and a review does not report them. Everything else has to be the same. Only the keeper of the shared types (F2) adds a line, always with a reason.

## Reading text and numbers

- **A whole number written as `1000.0`** is accepted wherever a whole number is expected, such as a token count, a status, the number of turns or a reset time. Python refuses it. No agent prints it, and JavaScript cannot tell it from `1000`.
- **JSON nested more than about 200 levels deep** is read. Python refuses it, in the stream as `non_json`. No agent prints it.
- **The names in `modelUsage` of Claude:** a name that is a whole number comes first, and `__proto__` is left out. No model has such a name. In the answer about the limits of Codex, a limit named `__proto__` is left out too, where Python checks it and can refuse the whole answer.
- **A number with more than about 300 digits** as a `resetsAt`, a status or a number of turns gives a warning with the plain shape of the line, because JavaScript reads it as infinite. Python reads the line, and for a `resetsAt` adds "with an impossible resetsAt". As the length of a window in the answer about the limits of Codex, it makes the whole answer count as none. Python leaves out only that window.
- **A reset time in the answer about the limits of an agent** is read as a date only with a time and a zone. Python also takes seconds or milliseconds since 1970 in a string, a minus sign as U+2212, and a time that is outside the years 1 to 9999 in UTC. The other way round, a time written in the year 0000 that is in year 1 in UTC is read, and Python refuses it. One time that is not read makes the whole answer count as none, with the other window. A plain number is read for Codex only, as in Python: as seconds, or as milliseconds above 20,000,000,000. We know of no answer of an agent with a time that is not read.
- **The file with the agent's answers to comments** is read when a number appears in it twice, and the last answer counts, also if an earlier one is no text. A field `__proto__` is left out. Python refuses the whole file if one of these values is no text, and posts that there is no answer. No agent is likely to write either.
- **Half of a surrogate pair** in JSON is accepted, for Python it is not JSON. `JSON.parse` takes it, and no agent prints it.
- **A byte order mark before a line** of an agent gives a warning with the real shape of the line instead of `non_json`, because `trim()` removes the mark.
- **Blank characters:** `trim()` and `\s` keep `\x1c` to `\x1f` and `\x85`, which Python takes as blank, and take a byte order mark as blank, which Python does not. This holds wherever a text is trimmed, split or matched at blanks. `\x1c` to `\x1e` do not end a line in the title of a run. They are rare in any text. The check for forbidden phrases is not covered: it has to find all that Python finds, except beside a letter that is newer than Unicode 15.0, or for an entry with such a letter.
- **A path to the list or message of forbidden phrases that names a user**, such as `~someone/list.txt`, is refused, also for your own name. Python looks the home up, Node cannot. `~/list.txt` works. The error says to write the whole path, because a list that is not found would allow everything.
- **The caller reads the files of forbidden phrases** and passes their bytes, or `null` if there is no regular file at the path. In Python the rule reads them itself. An error while reading, such as a missing permission, must stay an error and never become `null`, because then everything would be allowed. Bytes that are not UTF-8 are an `InvalidValueError` with our own text.
- **Which characters are letters** depends on the Unicode version: 15.0 in Python 3.12, 17.0 in Node 24. A forbidden phrase directly beside a letter that is newer than 15.0 is found by Python 3.12 and not here, because Node sees one longer word. A newer Python comes closer, and decides as Node does only with the same Unicode version. The same holds for an entry of the list that contains such a letter: Python ignores the letter, Node looks for the whole word, as it is written. This hides nothing that an entry asks for: beside an ordinary letter, both do not find it.
- **Names are sorted by UTF-16**, where Python sorts by code point. Only the order of names with an emoji and a rare other character at the same place can differ: the names of checks, and the hosts in the error "Not host names".
- **`"version": true` in a stored run profile** is refused. Python reads it as version 1. Nothing writes it.
- **`NaN` in JSON** is refused, because it is not JSON.
- **Whole numbers over 2^53** are refused as a count, because JavaScript would round them.
- **`\d` in a regular expression** means only 0 to 9, not the digits of other scripts.
- **Ids** are accepted only as 8-4-4-4-12 characters with hyphens, in small or capital letters. Python also takes them without hyphens or in braces. Only the key of a new run comes so from a page, see "An id in a request".
- **Times** have milliseconds, Python has microseconds. Nothing may depend on two events having different times: order by id. `Time` takes only the form with `T`, seconds, a zone and `:` in its offset. Python also takes a space, small letters, `+0000`, a comma or seconds since 1970. What an agent prints in another form, its parser turns into a date first and then calls `timeOf`.
- **The time in "The usage limit was reached again without progress after"** is written as `2026-12-11T12:05:00.000Z`, the one form of a `Time`. Python writes `2026-12-11T12:05:00+00:00`. No page reads the time out of this text.
- **The text of an error about wrong data** comes from Zod, not from Pydantic. Our own rules in it, such as `stop must be the latest stop`, keep their words, and all broken rules are named, not only the first.
- **A name or value inside an error** is printed as it is, in single quotes. Python changes the quotes for a text with a quote in it, and escapes a backslash or a line break. This holds for the provider in "No provider is configured as", the value in "Invalid boolean value for feature flag", and the step in "The workflow has no step" and "is followed by another step". Only a person reads these texts.
- **A stored snapshot whose text is not valid UTF-8** is refused with "sha256 does not match payload_json digest". Python says "'utf-8' codec can't decode byte". `node:sqlite` replaces broken bytes while reading, so the digest no longer matches. In both the run fails as `profile_unreadable`. Only if the broken byte stood for a `�` does the digest still match, and the snapshot is read as it was saved.
- **Broken UTF-8 in any other text column** is read as `�`. Python fails with "Could not decode to UTF-8 column". Only a damaged database file has such bytes, because both write only valid UTF-8.
- **The address of a Git remote with `[` or `]` between `://` and the path** gives no host for the network policy, also when the bracket is in the user name. Python gives one only if the host starts with `v`, hex digits and a dot, as in `https://[v1.abc]/r` or `https://u[]@v1.example.com/r`. A bracket in a user name has to be written as `%5B` or `%5D` anyway. An IPv6 address gives no host in both.
- **Two slashes at the start of a path** become one. Python keeps exactly two. They mean the same folder on macOS and Linux.
- **`RunFacts`, `IssueFact` and `PullRequestReading`** have no rules of their own, because our code makes them. The messages of the executor check each commit, `merged_as` too, which pull request 360 adds to them.
- **`TokenCounts`** refuses a number below 0 everywhere. In Python only the parsers do.

The length of a text is not a difference: an emoji counts as one character in both. Use `countCharacters` and `textOf`, because `length` and `max` of Zod count it as two.

## The database

- **Starting schema:** one file without `inbox_items`, whose feature is gone, and without `sessions.pr_url`, which nothing writes. The API still answers `pr_url` with `null`, because the pages must not change during the move.
- **No try of an update on a copy of the database, and no copy before a migration.** There is only one schema at the start. The first later migration adds both, and a test fails until then.
- **Each migration names the newest migration that a version must know to open the database** (`needs`, a column of `schema_migrations`). An installed Python version refuses a database with any migration that it does not know, and a start from a checkout only warns. Here every start checks, and a version opens the database if it knows the one that each unknown migration needs. Reason: the button that returns to the version before, which the owner approved.
- **Migrations are numbered files in one folder**, listed in `migrations.ts`. Python has dates and a folder for each feature. With numbers, a gap or a number used twice fails a test.
- **A file that is not empty and was not made by this server is refused.** The file and its `-wal` file stay unchanged. Python would add its tables to it.
- **One connection instead of several**, because the server has one thread. Only the check before the start and a backup open their own. After `close` no call that reads or writes works, while Python opens a new connection for work that still runs. So the stop (N1) closes the database last.
- **After an error that ends the whole transaction**, such as a full disk, every later call in the same transaction fails. Python would save what the code writes after it caught the error. No code does that today.
- **The lock of the database is an open SQLite transaction** on `<database>.lock` instead of `flock`, which Node does not have. A start waits for it for half a second, because two starts at the same moment could otherwise refuse each other.
- **Compacting the database waits for a running backup**, and a backup for compacting. Python runs both at once if the owner switches backups on at that moment, and the compacting fails if the backup takes longer than 5 seconds. Here those 5 seconds would block the whole server.
- **The reason in "The backup folder could not be written"** has the words of Node instead of Python, such as `EEXIST: file already exists`.

## The executor

- **A container has no `node_id`.** An executor belongs to one node and lists only the containers of that node. One whose label names another node is left out, so its session counts as missing, as today. The cleanup of Python would also stop that container. Here it keeps running, so the executor writes it into its log. With one node this cannot happen.
- **Times of the processor** are in microseconds instead of nanoseconds, because nanoseconds since the start can pass 2^53.
- **A failed look at the free space** holds the queue as `disk_unchecked`, whatever the reason was. Python holds it only for an `OSError`, and the message does not say which kind it was. The executor looks at both folders in one call and tells the first problem, where Python can show two.
- **A failed question about the session image** holds the queue as `image_unchecked`, also when the executor is gone. Python does this when Podman does not answer, and has no executor that can be gone. Without this the run would fail.
- **`create` and `start` are two calls.** A function that decides in between, such as `may_start`, cannot be sent to another process.
- **A start whose answer is lost** is not sent again. The server looks at the container, and asks again for about a minute if the node does not answer or refuses. If it has started, the server keeps it and the session goes on. If not, it removes the container first and only then creates another one, up to three in all. If it cannot find out, it tries once to remove the container, and the start fails. If that fails too, the cleanup removes the container when the node answers again. A `create` without an answer is sent again with the same attempt, up to three times in all, after a look whether it worked. A cancel ends the asking. Python discards the container at the first lost answer, and the start fails. The story is `lost-answer-to-a-start.json`.
- **A first start also stops earlier containers of its session**, as a reply does, so two starts of one session cannot leave two agents at work. If the node does not answer or refuses, it asks again for about a minute, and only then the start fails. Python looks for none, and fails at the first refused `create`.
- **A launch also compares the container** with the one its caller read. If another launch ended in the same state meanwhile, it starts nothing. Python compares only the state, and would start an agent with the old data.
- **A container found after a lost `create`** is started only if its proxy still runs. Otherwise it is discarded and created again, because its agent could not reach anything.
- **A failed `start` removes nothing in the executor.** The server discards the container, or looks at it first when Podman did not answer, because the agent may run by then. Python removes the container at once. A failed `create` removes everything in both, if Podman lets it.
- **A call to Podman that fails while Podman does not respond** fails with "Podman is not responding". Python tells the error of the command. A command that hangs fails with "Podman did not finish in time" in both. The kind of the error has to say whether the container can still be looked at.
- **A container that is gone** is named in the error of `start` and `inspect`, as `No such container: <id>`. Python tells the error of the command.
- **The ceiling of a container** (`ContainerPort.ceiling`) fails while the executor is gone. Python only reads its settings. The caller has to keep the last answer and use it then, because the page shows no peaks without a ceiling. Without an earlier answer the peaks are hidden until the executor is back.
- **An answer about the limits is dropped** when its program ends with an error, or runs out of time, before the server has stopped it. Python no longer looks at the program after the answer. The server asks again at the next turn, in Python after 5 minutes while an agent works and after 30 minutes otherwise.
- **The containers belong to the data folder**, because their instance id is made from its path. Python makes it from the path of the database, so neither server sees the containers of the other.
- **Without Podman on `PATH`** the executor starts, and the node counts as not responding. Python refuses to start.
- **The lines of a log come after an offset.** The executor keeps no position, so a new connection can go on.
- **The saved log is written before the transaction**, not inside it, because a flush blocks Node for too long. If a cancel, an archive or an outage is saved while a line is being written, the line stays in the log, but its meaning is not saved. Python lets them wait for the line. A stop, such as the one for silence, waits here too.
- **The saved log is in `data/server/logs/<session>/`**, and the logs of checks are `data/server/check-logs/<run>/<commit>.log`. Both belong to the server. An agent can no longer change its own log.
- **The log of a failed check** is read and written only for a commit in the right form, and not if the file is a symbolic link. It is flushed, and only its owner can read it. Python puts any text for the commit into the path, follows a link, does not flush, and leaves the rights to the system. Real commits always have the right form.
- **The retention deletes that log together with the artifacts** of the session. If the node does not answer, only the artifacts wait.
- **The disk of the server has its own check for free space.** The check of the node no longer covers it. It asks for 1 GB that is free right now. Python asks for 5 GB, and on macOS counts space that the system can clear, which Node cannot read. The node still asks for those 5 GB on its own disk, in the queue and when it creates a container.
- **Half a line at the end of a saved log is removed** when the log is opened or archived, also one that another container wrote. Order: cut the line, flush the file, then remove the marker.
- **The folder of the log is flushed** after the marker is renamed and before the line is written, and when the first line creates the log. Without this and the line above, a power cut can damage the log. Both are in [python-mistakes.md](./python-mistakes.md).
- **A log that has a marker is flushed when it is opened.** A line can be written whole while its flush failed or the server stopped before it. The next reader finds that line and the database moves past it, so without the flush a power cut could lose a saved line.
- **The folder is flushed after the archive gets its name and before the log is deleted.** Without it, a power cut could leave neither of them.
- **`archive_stream` always keeps an archive that is there.** Python has a second way that replaces it, which only tests use.
- **The markers of Python are not read**, neither those with two numbers nor those with four. The logs of the new server start empty, and the marker is JSON now.
- **The text of an error of the disk** is the one of Node, such as `ENOSPC: no space left on device, write`. Python writes `[Errno 28] No space left on device`. It can appear in the error of a session.
- **The first line creates the folder and an empty log before the marker**, so that one flush of the folder covers the log and its marker. After a stop before the first line is written, the archive holds an empty log, where Python makes none.
- **A project whose folder the executor does not know yet** counts as "Podman is not responding". In Python the folder comes with every call, so this cannot happen. For methods that start with `secrets.`, the kind `not_ready` only means that the search is not ready, and it becomes `SearchNotReadyError`, so that the fetch of a branch waits, as in Python.
- **Removing a workspace that is not there** counts as done, so a repeated request does not fail. Python refuses it. A folder that is no clone of Nightdokk is still refused.
- **A clone from a worktree** is made only if the executor finds the path in the list of the project's worktrees at that moment. Python looks it up before the start only.
- **A file is read in pieces.** When the file changes or a new one takes its name during a download, the download has to start again. If it changes during each of five tries to read one piece, the piece fails. Python keeps the old file open and sends the rest of it.
- **Attachments travel in pieces of 1 MiB** through the folder `uploads/`. A file that was not written to the end never appears under its name. In Python a part of it can stay. So `uploads/` and `artifacts/` have to be on one disk that knows hard links. Python needs neither.
- **Without its executor, Git, files, GitHub and the search for secrets do not answer either.** They count as "Podman is not responding" (`NodeUnavailableError`, no `RemoteError`), although they do not use Podman. In Python they are part of the server.
- **The path of an artifact** may not be absolute or contain `..`. Python has no such check, but it saves no such path.
- **An error of Git, `gh` or gitleaks over 16,384 characters is shortened** to its start and its end, because a message has a limit.
- **Of a check log over 1,048,576 characters**, the server gets only the part before the end of its last `##[error]` line, and at most that many characters. In Python the server gets the whole log. The run shows the same, unless more than 98 of 100 characters are times and colors.
- **The commit of a merge** has to be 40 hex characters. Python takes any text from GitHub. GitHub never sends another one.
- **Half of a surrogate pair in an answer to a comment, or in a text for the search for secrets,** becomes U+FFFD. In Python the answer fails, and the search gets a question mark. Python refuses such a text earlier, when it reads the file of the agent.
- **A folder of a project copy that cannot be made or cleaned** fails with `VcsError` and the same text. In Python it is an `OSError`. Before a run starts, both hold the run. While the checks of a pull request are read, Python only logs it, and here the run shows the problem. Both try again after a minute.
- **The error "Run workspace is missing"** cannot name the path, because the executor gives no path for a folder that is not there.
- **A folder that cannot be looked at**, because a folder above it is closed or its name is too long, counts as not there and not readable. Python ends such a request with an internal error when a project is added.
- **A worktree whose path is not valid UTF-8** is left out of the list, because JSON cannot carry it.
- **A `SavedLog` refuses a line until it is opened, and again after a failed write.** Python allows both, but no code does it. The model needs the log to be opened again.
- **A running session whose provider is no longer configured** fails with "The session log cannot be read: No provider is configured as 'codex'". Python writes only the key, "The session log cannot be read: 'codex'".

## Updates

- **Without the executor** a check for updates fails as `check_failed`, and the endpoints of the installation answer 503 with "Podman is not responding". If the executor is lost while such a request is answered, the last update can be shown without its commits, and the next request asks for them again. If it is lost just after an update has begun, the answer is 503 too, but the update goes on. In Python, Git runs in the server itself.
- **The running version is read once, when the executor has said `hello`.** If it cannot be read, it stays unknown until the next start, as in Python.
- **The reason in "npm run update did not start", "The state of the update cannot be read" and "The running version of Nightdokk is unknown"** has the words of Node or of the executor, such as `spawn node ENOENT` or `the command ended with exit code 1`.
- **An update counts as begun with the first characters that its command prints.** Python waits for the whole line, also longer than the 20 seconds.
- **A state of the update that is not valid UTF-8** is read with "�" in place of the broken bytes. If it is no valid state then, the answer is 503. Python answers with a plain 500 for each of them.
- **While `npm start` or an update writes its state**, reading the version of the page stops the whole server for up to a second. In Python only the request that asks waits. Node has one thread, and the state is written in a moment.
- **A commit in the saved state that has not 40 small hex digits** makes the endpoints of the installation answer 500, because the messages of the executor check each commit. Python lists the commits, or shows the last update without them if Git does not know the commit. A checkout with SHA-256 ids has no known version. `npm run update` saves only full ids, and this project uses SHA-1.
- **`true` and `false` in the state of the update** have to be written so. Python also takes `1` or `"true"`.
- **The path in `NIGHTDOKK_UPDATE_STATE`** may be relative or have `..` in it. Python does not start with a relative or empty one, and compares paths as they are written. `npm start` always gives a full path.
- **A file whose name ends in a line break, or in `.test.` and a letter outside a to z**, counts as code or page. Python gives the first no kind if it ends in `.md`, and the second none.
- **A symbolic link that leads to itself** in place of `index.html` or `node_modules` is an error. Python takes it as missing.
- **A build of the pages is done when `npm` has ended and its error output is closed.** Python also waits for a child process that only holds the standard output.
- **The socket of a shared prototype** may have a longer path than the 103 bytes that Python allows on macOS.

## HTTP

- **Wrong input** is answered with 422 and a list with `type`, `loc`, `msg` and `input`, as in Python, but `type` and `msg` come from Zod, and there is no `ctx`. Only one part of the request is named (query, then path, then body), because the library stops at the first wrong one. The pages show only `msg`.
- **A body that is not JSON** gets 400, and a JSON body sent as another type gets 415. Python answers 422 for both. Invalid UTF-8 in a JSON body gets 400 in both, and is never replaced by `�`. The pages and the commands in the README send JSON as JSON.
- **A form that ends in the middle** gets 400. Python takes the fields that arrived whole and drops the rest, so an upload could be missing without an error.
- **A wrong method on a known path** gets 404 instead of 405, and a path with a slash at its end gets 404 instead of a redirect. `HEAD` on the path of a `GET` gets 200 instead of 405. The pages use none of them.
- **While the executor does not answer**, the endpoints that need the disk of its computer answer 503: a new project, the worktrees of a project, and the folder, the archive question and the content of an artifact of a session. In Python the server reads that disk itself, so this cannot happen there.
- **A query parameter given twice**, such as `?tag=a&tag=b`, is refused with 422. Python takes the last one. The pages never send one twice.
- **A number in a query** has only digits and a sign. Python also takes `50.0` and `1_0`. The pages never write them like that.
- **Broken UTF-8 in a query**, such as `?tag=%FF`, is kept as the text `%FF`. Python replaces it by `�`. No page sends it.
- **An id in a request** has its dashes. Only the key of a new run may come without them, and the id in `GET /api/runs/{run_id}`, because the pages send their own key in both. Python takes every id also without dashes, in braces, or after `urn:uuid:`. The pages send all other ids as they got them.
- **Yes or no in a JSON body** is `true` or `false`. Python also takes texts such as `"yes"`, and `1` and `0`. Only `needs_graphics` of a new session is one, and no page sends it.

## Other devices

- **Each endpoint needs a decision** about who may ask for it, in `api/visitors.ts`. Without one the server does not start. Python lets every visitor use an endpoint without a rule. The decisions are those of Python.
- **Every address in `X-Forwarded-For` has to be of this computer**, without a port, a bracket or an empty part. Python (uvicorn) judges the last address that is neither `127.0.0.1` nor `::1`, so a foreign one before `127.0.0.2` is not seen. Here such a request does not count as coming from this computer. `FORWARDED_ALLOW_IPS` of uvicorn, which nothing sets, is not read.
- **A device that is removed loses its connection**, and an upload still on its way fails. An action whose request had arrived whole goes on to its end. In Python this holds only for work that runs in a thread, which is most of it. Python cancels other work at its next `await`. If nothing was sent yet, Python answers 500, and here the connection just ends.
- **An open request ends when its 30 days are over, also if the computer slept meanwhile**, then within an hour after it wakes up. Python waits the time that was left at the start, and its clock stands still during the sleep.
- **The visitor is checked before the body** of `PUT /api/remote-access`. Python answers 422 first if the body is not JSON.
- **Requests that our pages do not send** are read by Node and Hono: a path with `..`, `%2F` or a backslash, a whole address as the path, an unknown method or `CONNECT`, more than 16 KB of headers, an unusual or second name of the host, the same cookie or `Accept` twice, or a cookie with `%`. Some get another refusal, and a few work in only one of the two servers. Each still needs the exact host and a working link or cookie.
- **An error in the gate** has our own text in the log, without the path, because it can hold a link. Its answer has the shared headers too. The warning about the list of devices ends with the reason instead of a traceback.
- **The pages for devices** have an `ETag` made from their content, and no `Last-Modified`. The answer to a `HEAD` has no `Content-Length`. A request for a part of a file gets the whole file. A folder without `/` at the end of its address is not found, where Python would redirect to its `index.html`, and neither is a file with `/` at the end or an API address with an encoded `/api/`. A `404.html` is not looked for. A file that the server may not read answers 500, where Python answers 401 or breaks off. A `.map` is sent as JSON, and an `.svg` with its charset. Our built pages need none of these.
- **When remote access closes, a request that still waits at the limit** loses its connection. In Python it gets the answer 500. A connection that has not asked anything yet takes up the whole limit, which is a second when the access is turned off. Python closes it at once.
- **The reason in "Cannot listen on"** has the words of Node, such as `listen EADDRNOTAVAIL: address not available`.
- **Pages that were lost are built into a new folder.** Python builds them into the same one again. When that build fails, Python also deletes what was left in the folder, and here it stays until the access closes.
- **An address that means every network**, such as `0.0.0.0`, is refused when the port for devices opens. Python would listen on it, but the search for the home address never returns one.
- **An installed site whose folder is gone** is refused before the address is saved. Python saves it first, so the access counts as on and is tried again, and the devices of an old address are forgotten.
- **A build of the pages that fails with an error** is deleted. Python keeps the folder, and its next try serves a half-built page. The real build returns its problems instead.
- **The port for devices writes nothing into the log** when it opens, closes or cuts a request at the limit. In Python uvicorn writes a few lines.
- **`prototype:share` that is ended with `SIGTERM`** stops in the same way as with Ctrl-C and ends with 0. Python stops too, but ends with the signal.

## Several computers

- **An executor is found by `node_id`**, although there is only one.
- **The number of runs at once is asked for a node**, and the queue counts only the runs of that node. The answer stays 3. The pace after an overload gets it as a parameter.
- **"Recovered" and "down" belong to a node.** One computer that does not answer must not hold up the others.
- **The recovery judges only sessions whose node has answered.** The others would fail as missing.
- **No call hands over a path of the executor.** It names a session, a check or a project, and a name inside the folder. Four calls keep a path, because the owner chose or sees it: `setFolder`, `lookAt`, the list of worktrees with the `worktree` of `clone`, and the folder that `look` shows.
- **`source_ref` of the first session of a run** without a chosen source is the path of the owner's folder, as in Python, because the project has it. If it starts from the copy of a project, or a later session takes over a workspace, it is the name of the branch, where Python writes the path of the folder. A chosen source stays what was chosen. No page shows it, and nothing reads it after the start.
- **Each computer fetches its own copy of a project**, and has its own problem and its own time for the next try. Python has one of each for a project.
- **A run whose computer does not answer waits in the queue with that reason**, and its project is asked for again after a minute. Python reads the address of the project itself, so this cannot happen there.

## Overlapping work

- **Taking the same lock twice fails at once.** Python has an `RLock` for the branches and for the runs, and `fetch_once` takes the first one twice through `fetch`. In TypeScript the inner function does not take the lock.
- **A session turn inside a log turn fails at once**, and so do two turns of one kind, because they could wait for each other for ever.
- **Turns of a session are first come, first served.** In Python any waiting thread may get the turn next. Two exceptions stay as in Python: after a cancel is asked, all others that wait give up, and a stop lets a waiting report go first. For that the stop gives the turn back, waits until the reports have ended, and then joins the end of the line.
- **Spawned work that fails is logged.** In Python the thread ends, and the error is only printed.
- **A reader whose session ends just before it opens the log** ends without a word. Python logs one error, "A running session with a container is required". The session is the same in both.
- **Right before a queued run starts, the queue looks again** whether the run still waits, has no session and a place is free. Python counts the free places once for each pass. A session can go on in between, such as after a reply, and Python then starts one run more than the limit.
- **An approval of an unknown run while the server stops** says that the run is not found. Python says that Nightdokk is stopping. The run is read first, because its computer decides which lock to take.
- **An error while the server works on a pull request, reads its checks, answers its comments, merges it or fetches the copy of a project is not logged during a stop**, because every call that the stop cuts off fails then. Python logs it, also the warning that the comments wait for GitHub. Before a stop, both log it.
- **The facts of a run about its pull request are read again after Git has answered**, so what was saved meanwhile counts, such as a new commit or an approval. Python uses the older ones.
