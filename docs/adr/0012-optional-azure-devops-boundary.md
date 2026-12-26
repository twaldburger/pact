---
type: Decision record
title: "Keep Azure DevOps optional and driven only by explicit operations"
description: Why the Azure DevOps integration stores only mappings, authenticates through Azure CLI, and reaches the network only on named presses.
---

# Keep Azure DevOps optional and driven only by explicit operations

The plan may carry an Azure DevOps mapping - the organisation address, the
project and the mapping lists - as plan data, so it travels with a shared plan.
Credentials are never stored in the plan, the config or the browser. PACT
obtains a Microsoft Entra access token from the user's Azure CLI session on the
first operation, keeps it in server memory only, and refreshes it before
expiry. If Azure CLI or the connection is unavailable, the local plan keeps
working unchanged.

PACT calls Azure DevOps only on the explicit actions that reach it: `Test
connection`, `Save mapping`, `an import`, `linking an existing Assignment`, `a
sync`, `a write back` and `picking the ADO stack rank sort`. There are no
timers, polls or background checks. Imports, links and syncs write through the
plan store like other plan changes, with the same validation, atomic write,
stale-write guard and one-step Undo. Sync compares fields and raises conflicts
for a person to resolve rather than guessing. Setup and use are separate: the
mapping settings live under Settings, while import and sync operations open
from the ADO panel.

Rejected alternatives: a mandatory connection or startup fetch (which makes a
local tool depend on a service), storing a token in PACT (which adds a
credential store to a local-first app), or silent last-writer-wins sync (which
hides divergent edits).
