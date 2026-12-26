---
type: Decision record
title: "Keep plan data and local settings in separate files"
description: Why the plan JSON holds shared plan data while data/config.json holds local view settings and the active plan path.
---

# Keep plan data and local settings in separate files

The active plan is one `.pact.json` file holding the plan's shared content:
the plan period, Percentage step, sprint cadence, holidays, People, Projects,
Assignments, Milestones, tag colours, the report's tag selection, Currency and
any Azure DevOps mapping. Saved display and report settings, together with the
active plan path, live in `data/config.json` beside the app, per installation.

The split keeps personal or machine-local presentation state out of a plan file
that may be shared, copied or reviewed by others, and lets a reader open the
same plan with their own zoom, sort, palette and report settings. Session-only
inputs - the Filter, the Marker's date and Show archived - stay in memory rather
than either file.

Writes to both files are atomic, through a temporary file renamed over the old
one. The plan store refuses a write when the plan changed on disk underneath it,
so two windows cannot silently overwrite each other. Undo history is the running
server's memory (the last 100 whole-plan snapshots); it survives a page reload
and is deliberately not persisted. The app keeps no automatic backups. `Reset
view` resets the saved settings and leaves the plan, the active plan path, the
Filter and the Marker's date alone.

This refines ADR-0001: the plan is still one readable JSON file and the single
source of truth for plan content, while config holds only local choices and
which plan is active.
