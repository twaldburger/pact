---
type: Decision record
title: "Derive report figures from the plan with shared rules"
description: Why the reports are read-only views computed from the plan and why the app, reports and command line share one calculation layer.
---

# Derive report figures from the plan with shared rules

The Report page is a read-only view of the plan. It edits no People, Projects,
Assignments or Milestones; its figures are computed from the plan when
requested and never stored in the plan. It respects the Filter, the plan period,
the zoom buckets, Show archived and the rule that absences are left out of
every figure. Six reports are exposed - By project, By person, By tag,
Utilisation, Tag catalog and Tag matrix - with FTE-days, Allocation and Cost
measures where they apply.

One set of pure modules owns the arithmetic: `public/lib/report-content.mjs`
and the working-day rules in `public/lib/workdays.mjs`. Working days, holidays
and absences, absolute Allocations from ADR-0006, time buckets, totals and
denominators all come from there. The report UI and `lib/query.mjs`, which
answers `bin/pact.mjs`, call those same modules, so a figure in the grid, a
report table or plot, and a command-line answer cannot drift apart.

Report display choices are saved in `data/config.json`; the Filter remains a
session query. The only report state carried by the plan is the tag selection
needed for a report to travel with a shared plan.

Rejected alternatives: storing derived totals in the plan (they go stale as
records change), or letting the UI and command line each own a calculation
(two sources of truth for the same number).
