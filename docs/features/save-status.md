---
type: Reference
title: Save status
description: What the save status beside the PACT wordmark tells you, how to read its three words, and what to do when a write fails.
scope: Covers the save status beside the PACT wordmark and what it says about plan writes. For the rest of the shared bar read [Top bar](top-bar.md); for the panels that make those writes read [Panels and drawer](panels-and-drawer.md).
---

# Save status

## Short read

Save status tells you whether your changes to the plan have reached the plan file. It reads `Saved` once a write lands, shows `Saving...` while a write is in flight, and shows `Not saved` when a write fails, so you know whether the file on disk matches what you see.

## Using it

Look beside the PACT name at the top of the page for the save status, and read its three words this way:

- `Saved` - your changes have reached the plan file.
- `Saving...` - PACT is saving a change; wait a moment for it to finish.
- `Not saved` - the last change did not reach the plan file. An alert explains why. Fix the cause and make the change again, or make any later change that saves; `Not saved` stays until a later save succeeds.

Only changes to the plan itself update the status. Typing in a panel without saving, typing a filter, changing a saved setting, or running a read-only Azure DevOps press such as `Test connection` or a preview that writes nothing do not change the plan file and leave the status alone.

The record editors that produce plan saves, and the panels that hold the plan's settings, are described on [Panels and drawer](panels-and-drawer.md).

## Good to know

Exact status, live-region and alert rules.

Save status sits beside the wordmark after the plan period. While any write is in flight the word is `Saving...`; with none in flight, the most recent write's fate decides. `Not saved` stays on screen in the signal colour until a later write lands.

Save status is read-only and a polite live region, so a screen reader announces each change of state while a failing write keeps the refusal in its own alert.

Save status tracks plan writes only. Save status is about the active plan file only. A read or a saved-setting store is never a write, and the status is not saved in the plan or the config.
