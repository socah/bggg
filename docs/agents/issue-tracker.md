# Issue tracker: Beads (`bd`)

Issues and specs for this repo live in the local Beads database (`.beads/dolt/`). Use the `bd` CLI for all operations. Run `bd prime` if Beads context is missing.

## Conventions

- **Create an issue**: `bd create "<title>" --description="..." --type=task --priority=2` (use `--body-file -` / `--stdin` for multi-line bodies, and `--labels="a,b"` for labels).
- **Read an issue**: `bd show <id> --json` and `bd comments <id> --json`.
- **List issues**: `bd list --status=open --json` (filter with `--label`, `--status`, `--type`, or run `bd ready --json` for unblocked open work).
- **Make an issue a sub-issue of a parent**: `bd create "<title>" --parent <parent-id> ...` (use `--no-inherit-labels` if child labels should not inherit from the parent). List children with `bd children <parent-id>`.
- **Blocking**: `bd create ... --deps blocked-by:<blocker-id>` or `bd dep add <blocked-id> <blocker-id>` (equivalently `bd dep <blocker-id> --blocks <blocked-id>`). Inspect with `bd dep list <id>` or `bd dep tree <id>`.
- **Count open blockers / find startable work**: `bd ready --json` lists open, unblocked issues automatically.
- **Comment on an issue**: `bd comments add <id> "<comment>"` (or `-f <file>` for long comments).
- **Apply / remove labels**: `bd label add <id> "<label>"` / `bd label remove <id> "<label>"`.
- **Claim**: `bd update <id> --claim`.
- **Update fields**: `bd update <id> ...` (never use `bd edit`, which opens an interactive editor).
- **Close**: add any closing explanation with `bd comments add <id> "<explanation>"`, then `bd close <id> --reason="..."`.

Prefer `--json` when parsing `bd` output programmatically. Follow the repository's conservative sync policy: do not run `bd dolt push` unless explicitly requested.

## When a skill says "publish to the issue tracker"

Create a Beads issue with `bd create`.

## When a skill says "fetch the relevant ticket"

Read it with `bd show <id> --json` and `bd comments <id> --json`.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single parent issue (epic) with **child** issues as tickets.

- **Map**: `bd create "<title>" --type=epic --labels="wayfinder:map" --body-file -` holding the Notes / Decisions-so-far / Fog body.
- **Child ticket**: `bd create "<title>" --parent <map-id> --no-inherit-labels --labels="wayfinder:<type>"` (`research`/`prototype`/`grilling`/`task`).
- **Blocking**: `bd dep add <child-id> <blocker-id>`.
- **Frontier query**: `bd ready --parent <map-id> --json` (or intersect `bd children <map-id> --json` with `bd ready --json` to find open, unclaimed, unblocked children in map order).
- **Claim**: `bd update <id> --claim`, the session's first write.
- **Resolve**: `bd comments add <id> "<answer>"`, then `bd close <id> --reason="..."`, then update the map's `## Decisions so far` section via `bd update <map-id> --description="..."`.
