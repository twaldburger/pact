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

Save status sits beside the PACT wordmark after the plan period. Read its three words this way:

- `Saved` - every plan write has landed and the file on disk matches the plan on screen.
- `Saving...` - a write is in flight; wait a moment for it to finish.
- `Not saved` - the last write failed, so the change did not reach the plan file. The refusal itself appears in its own alert. Fix the cause and make the change again, or make any later write that lands; `Not saved` stays on screen until a later write succeeds.

Save status follows plan writes only. A half-filled panel, a typed filter, a changed saved setting and a read-only Azure DevOps press (`Test connection`, or a preview that writes nothing) are not plan writes and leave the status alone.

The record editors that produce plan writes, and the panels that hold the plan's settings, are described on [Panels and drawer](panels-and-drawer.md).

## Good to know

Exact status, live-region and alert rules.

While any write is in flight the word is `Saving...`; with none in flight, the most recent write's fate decides. `Not saved` stays on screen in the signal colour until a later write lands.

Save status is read-only and a polite live region, so a screen reader announces each change of state while a failing write keeps the refusal in its own alert.

Save status is about the active plan file only. A read or a saved-setting store is never a write, and the status is not saved in the plan or the config.
