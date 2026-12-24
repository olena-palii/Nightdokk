# Nightdokk

- Never raise a limit, add a suppression or an allow-list line, or loosen a test to make a check pass.
- Build only what is needed now: no fallbacks, and no support for old versions or for input nobody has seen.
- A container never gets the database, the host's `.git`, SSH keys, or push tokens.
- A new UI feature starts in the [prototype](./frontend/src/prototype/README.md).
