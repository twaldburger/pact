---
type: Reference
title: Top bar, save status and panels
description: What the shared top bar, the plan save status and the three panel forms do, and the exact rules they follow.
---

# Top bar, save status and panels

## Summary

The top bar is the shared control strip above the Plan and Report boards. It
carries the plan identity, the page and workspace controls, Undo/Redo and
Settings. Save status beside the wordmark reports whether plan writes have
landed. Panels edit records and settings as anchored editors, the right-hand
settings drawer or the centred Azure DevOps operations panel, all under one
modal layer.

## Using it

The top bar is shared by the Plan and Report pages. Its left side carries the
identity: wordmark, plan period and save status. The working controls sit to
the right: switch pages with `Plan`/`Report`, open Azure DevOps with `ADO`,
filter the board, jump to `Today`, change scale and density with the zoom,
row-height and Grid-spacing controls, step through changes with Undo/Redo, and
open Settings. The controls wrap into right-aligned rows when the window
narrows, so every control stays reachable.

Save status sits beside the wordmark after the plan period. It reads `Saved`,
`Saving...` or `Not saved` and follows plan writes only, leaving other local
changes alone. A failed write keeps `Not saved` on screen until a later write
lands.

Panels take three forms. Record editors for Assignments, Projects, People and
new Assignments open beside the control that opened them and stay within the
viewport. Sprints, Holidays, Tags, Milestones, Azure DevOps settings, Plan
file and Help open in the right-hand settings drawer below the top bar, sized
to their content and scrolling internally when long. The Azure DevOps
operations panel opens from `ADO` as a centred sheet over the grid. Opening a
Milestone from the Milestones list stays in the same sheet, and Help keeps its
title, document switch and search fixed while its prose scrolls.

All three forms share one modal layer: a click outside the panel or `Esc`
closes it, the grid behind it is blocked, and `Tab`/`Shift+Tab` stay inside it.
Focus moves into the panel when it opens and returns to the control that
opened it when it closes.

## Rules/reference

Measurements, limits and accessibility rules for the top bar, save status and
panels.

### The top bar

The identity (wordmark, plan period and save status) sits at the left of the
first row. The controls follow in their original order: `Plan`/`Report`,
`ADO`, the Filter, `Today`, the zoom group, the row-height pair, the
Grid-spacing pair, Undo/Redo and the Settings glyph.

When the window has room for everything, the controls sit right-aligned on one
row. When it does not, they wrap in that order into as many right-aligned rows
as needed, so no control is hidden, clipped or scrolled sideways. The Filter
keeps its 16rem input whenever its container is wide enough and shrinks only
when the container is narrower.

The bar's rendered height is measured and sets `--bar-h`. The board below it,
the settings drawer and the centred operations panel start under the bar it
actually drew, so they neither overlap it, leave a gap below it, nor cap a
panel against a stale bar height.

### Save status

While any write is in flight the word is `Saving...`; with none in flight, the
most recent write's fate decides. `Not saved` stays on screen in the signal
colour until a later write lands.

Save status tracks plan writes only. A half-filled panel, a typed filter, a
changed saved setting and a read-only Azure DevOps press (`Test connection`, or
a preview that writes nothing) are not writes and say nothing.

It is read-only and a polite live region, so a screen reader announces each
change of state while a failing write keeps the refusal in its own alert.

### Panels and the settings drawer

A panel is a record editor anchored beside the control that opened it, a
settings surface in the right-hand inset drawer, or, for the Azure DevOps
operations panel alone, a sheet centred over the grid below the top bar.

Assignment, Project, Person and New assignment panels are anchored editors:
each opens beside its trigger with an 8px gap, flips to the other side when
there is no room, and keeps its content height capped to the viewport.

Sprints, Holidays, Tags, Milestones (its list and its Add/Edit form), Azure
DevOps settings, Plan file and Help open in the
[settings drawer](../../GLOSSARY.md#settings-drawer): an inset right-hand sheet below the
top bar, with a 12px inset (`--drawer-inset`, `--sp-4`) below the bar and from
the right edge, and the same 12px reserved above the bottom edge as its cap.
Each panel keeps its own width: Holidays 24rem, Sprints 30rem, Tags 26rem,
Milestones list and Add/Edit form 26rem, ADO settings 24rem, Plan file 24rem
and Help 34rem. Its height follows its content, capped at the space from below
the bar to the bottom inset, so a short drawer such as Plan file stays short
and a long one scrolls internally. Help keeps its title, document switch and
search fixed and scrolls only its prose. Opening a Milestone from the
Milestones list replaces the list with the Add/Edit form in the same sheet.

The Azure DevOps operations panel is not in the drawer: it opens from the
`ADO` button in the top bar, is centred horizontally over the grid at the same
12px inset below the top bar (`--drawer-inset`) and the same 12px reserved
above the bottom edge as its cap, and is 46rem wide with `max-width:
calc(100vw - 2 * var(--drawer-inset))`. Its height follows its content up to
the cap, and a long body scrolls internally. It centres with auto margins
rather than a translated left, so the entrance animation's transform never
fights the centring.

Every panel is a raised surface: `--panel-surface` (`#FFFFFF`), a 1px border in
`--rule-strong`, and a two-layer ink shadow, with a full-viewport `.panel-layer`
carrying the 30% `--ink` veil over the page behind it. The sticky footer paints
the panel's own surface.

Small menus and popovers are not panels and keep their canvas surface, a 1px
`--rule-strong` border, and no shadow or veil: they are Settings, Filter
suggestions, sort menus, the operations panel's row actions menu, colour
pickers, the Milestone Related projects list and the other fixed dropdowns.

The [settings drawer](../../GLOSSARY.md#settings-drawer), the centred
operations panel and every [anchored panel](../../GLOSSARY.md#anchored-panel)
share the same modal layer: clicking outside the panel or pressing `Esc`
closes it, the grid cannot be clicked while it is open, and the dialog carries
`aria-modal="true"` while the page behind it is inert and hidden from assistive
technology. `Tab` and `Shift+Tab` stay inside the open panel, nested menus and
popovers included, wrapping at its ends.

Focus returns by stable identity to the control that opened the panel: a
record editor returns to the redrawn block, row header or rail row after Save,
even when the record moved to another row, Person or Project, and a panel
opened from the Settings menu returns to the Settings button. Opening a panel
moves focus into it (the close control, or Help's search field), and the
settings drawer slides and fades in from the right under the stylesheet's
reduced-motion rule.
