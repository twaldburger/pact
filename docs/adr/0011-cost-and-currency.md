---
type: Decision record
title: "Model Cost from optional daily rates and one plan Currency"
description: Why Cost is derived from a Person's optional Daily rate and a plan-level Currency, with no exchange-rate conversion.
---

# Model Cost from optional daily rates and one plan Currency

A Person may carry an optional whole-number Daily rate from 1 to 9999 in the
plan's Currency; a blank rate means no rate. The plan carries one Currency code
- USD, CHF or EUR - defaulting to USD when absent. Changing Currency relabels
amounts and converts nothing.

Cost is derived, not stored: FTE-days valued at each Person's Daily rate, on
the three merged reports - By project and By tag in Table and Area modes, and
By person, which is Table-only - and optionally in the Projects stack through
the saved Stack value setting. Utilisation, Tag catalog, Tag matrix and the Plan
grid do not show Cost. Exact costs stay unrounded for totals and denominators; display rounds to
whole units and groups digits, each Cost report heading states the Currency
once, and exact ISO amounts remain in tooltips, the API and the command line.

Unrated work contributes no Cost. A row with no rated work reads `No rate`; a
row with some rated and some unrated work shows its rated cost in the signal
colour with a leading `*` and a tooltip explaining that only rated cost is
shown. By person `Of offer` is assigned Cost over offered capacity valued at
that Person's rate.

Rejected alternatives: storing a Currency per Person (which allows incompatible
totals), converting on a Currency change (which introduces a hidden
exchange-rate policy), or treating a missing rate as zero (which makes an
incomplete figure look complete).
