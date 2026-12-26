---
type: Decision record
title: "Expose the plan to agents through a CLI over the app's own rules"
description: Why PACT ships a dependency-free command line that reads with the report modules and writes only through the running app.
---

# Expose the plan to agents through a CLI over the app's own rules

`bin/pact.mjs` is a first-class interface alongside the browser app, not a
separate implementation. Reads go through `lib/query.mjs`, which resolves the
period and calls the same report modules as the page, so command-line answers
and report figures share one calculation. `--json` returns the same answer as
structured data, and `view` exposes the saved and derived display state so an
agent can check what the app is drawing.

Writes are previewed by default and require `--apply`; they never edit JSON
directly. Before writing, the tool verifies that the running app holds the
intended plan file and sends the change through the same HTTP route the
interface uses, so the app's validation, atomic write, stale-write guard and
Undo step apply. After writing, it reads the plan back and fails if the change
did not land.

The tool never deletes anything: archive and restore, and holiday removal, are
the reversible plan operations. Permanent deletion stays in the app, where it
is visible and undoable. The command table in `docs/agent-tooling.md` is
generated from the tool's own command definitions.

Rejected alternatives: a separate CLI that edits the plan file directly (which
skips validation, the concurrency guard and Undo), or duplicating report and
validation logic in the tool (which lets the two interfaces drift).
