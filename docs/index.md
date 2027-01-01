---
type: Index
title: PACT documentation
description: Every page under docs/, with what it is for.
---

# PACT documentation

The documentation outside [`README.md`](../README.md), which is the front door,
[`GLOSSARY.md`](../GLOSSARY.md), which is the language, and
[`AGENTS.md`](../AGENTS.md), which is the map an agent reads. Every page under
`docs/` is listed here with one line saying what it is for, and the map that
sits outside it is listed first.

- [AGENTS.md](../AGENTS.md) - the map for a new agent: what to read, and the
  rules for answering.
- [features.md](features.md) - the feature reference: what each capability does,
  how it behaves and where its controls live.
- [features/top-bar.md](features/top-bar.md) - the shared top bar on the Plan
  and Report pages: using its controls and the layout rules it follows.
- [features/save-status.md](features/save-status.md) - the save status beside
  the wordmark: what its three words mean and what counts as a plan write.
- [features/panels-and-drawer.md](features/panels-and-drawer.md) - anchored
  record editors, the Settings drawer and the centred ADO operations panel.
- [agent-tooling.md](agent-tooling.md) - the command line: the reads, the writes,
  the Azure DevOps imports and syncs, the limits, `view` for what the app is
  drawing, and the command table the tool generates for itself.
- [checking-appearance.md](checking-appearance.md) - how to check what the app
  draws: measure it or look at it, and what to say when neither happened.
- [adr/0001](adr/0001-no-dependency-node-server-with-a-json-file.md) - run PACT
  as a dependency-free Node server over a single JSON file.
- [adr/0002](adr/0002-no-framework-and-no-build-step.md) - hand-write the front
  end: no framework and no bundler.
- [adr/0003](adr/0003-assignment-is-the-timeline-item.md) - the Timeline item is
  an Assignment, not a Project on a row.
- [adr/0004](adr/0004-rows-are-scaled-to-availability.md) - a row's full height
  was that Person's Availability; superseded by 0006.
- [adr/0005](adr/0005-archive-rather-than-delete.md) - removing a Person or a
  Project archives it.
- [adr/0006](adr/0006-allocations-are-absolute-so-rows-are-a-full-fte.md) -
  Allocations are absolute, so every row is a full FTE.
- [adr/0007](adr/0007-deletion-beside-archiving.md) - deletion exists beside
  archiving.
- [adr/0008](adr/0008-plan-data-and-local-settings.md) - keep plan data and
  local settings in separate files.
- [adr/0009](adr/0009-derived-reports-and-shared-calculation.md) - derive
  report figures from the plan with shared rules.
- [adr/0010](adr/0010-typed-and-weighted-tags.md) - tags are separate
  vocabularies with typed keys and optional weights.
- [adr/0011](adr/0011-cost-and-currency.md) - model Cost from optional Daily
  rates and one plan Currency.
- [adr/0012](adr/0012-optional-azure-devops-boundary.md) - keep Azure DevOps
  optional and driven only by explicit operations.
- [adr/0013](adr/0013-agent-tooling-over-app-rules.md) - expose the plan to
  agents through a CLI over the app's own rules.
- [index.md](index.md) - this page: the list of documentation pages.

The ADRs are numbered in the order the decisions were made, and a later one may
amend an earlier one in place; read the one a page links to, not the oldest on
the subject.
