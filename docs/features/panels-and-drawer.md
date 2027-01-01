---
type: Reference
title: Panels and drawer
description: Where record editors, the Settings drawer and the Azure DevOps operations panel appear, what each lets you do, and the exact layout, layering and focus rules they follow.
scope: Covers the three panel forms - anchored record editors, the right-hand Settings drawer and the centred Azure DevOps operations panel - and how to open, use and close them. For the shared bar that opens them read [Top bar](top-bar.md); for what their writes report read [Save status](save-status.md).
---

# Panels and drawer

## Short read

PACT edits records and settings in three panel forms: record editors that open beside the record, a right-hand Settings drawer for the plan's settings and Help, and a centred Azure DevOps operations panel for import, link, sync and write back. They open over the board, close with `Esc` or a press outside, and return you to where you were.

## Using it

Record editors open beside the record or control that opened them: an Assignment, Project, Person or New assignment panel. Use them to edit that record where it sits, including its fields, tags, notes and actions such as Copy, Archive and Delete. The feature reference covers each record's fields under [People](../features.md#people), [Projects](../features.md#projects) and [Assignments](../features.md#assignments).

The Settings drawer opens from the Settings glyph (`...`) in the top bar as a right-hand sheet below the bar. It holds the plan's settings and Help:

- `Sprints...` sets the sprint cadence, length and per-sprint adjustments.
- `Holidays...` lists and edits holiday dates per Location.
- `Tags...` chooses which tag keys colour by and the colour of tag values.
- `Milestones...` lists milestones and edits a milestone's date, colour, tags, note and related Projects.
- `Azure DevOps...` sets the organisation, project and mapping and offers `Test connection`.
- `Plan file...` shows the active plan file and lets you open another or create a new one.
- `Help...` opens the searchable help in the drawer, with a page tree beside the article.

The drawer is sized to its content, up to the space below the bar, and scrolls inside when a panel is long. Opening a milestone from the Milestones list replaces the list with the Add/Edit form in the same sheet.

The Azure DevOps operations panel opens from the `ADO` button in the top bar as a centred panel over the grid below the bar. It is not in the drawer. It is where you import a work item, link or unlink records, sync titles, write a linked Assignment back and review the plan's linked items.

All three forms share one modal layer: a press outside the panel or `Esc` closes it, the board behind it cannot be clicked while it is open, focus moves into the panel when it opens, and focus returns to the control that opened it when it closes.

## Good to know

Exact measurements, layering, focus and accessibility rules for all three forms.

### Anchored record editors

Assignment, Project, Person and New assignment panels are anchored editors, and every [anchored panel](../../GLOSSARY.md#anchored-panel) opens beside its trigger with an 8px gap, flips to the other side when there is no room, and keeps its content height capped to the viewport.

### The settings drawer

Sprints, Holidays, Tags, Milestones (its list and its Add/Edit form), Azure DevOps settings, Plan file and Help open in the [settings drawer](../../GLOSSARY.md#settings-drawer): an inset right-hand sheet below the top bar, with a 12px inset (`--drawer-inset`, `--sp-4`) below the bar and from the right edge, and the same 12px reserved above the bottom edge as its cap.

Each panel keeps its own width: Holidays 24rem, Sprints 30rem, Tags 26rem, Milestones list and Add/Edit form 26rem, ADO settings 24rem, Plan file 24rem and Help 60rem, capped to the viewport width minus the insets. Its height follows its content, capped at the space from below the bar to the bottom inset, so a short drawer such as Plan file stays short and a long one scrolls internally. Opening a Milestone from the Milestones list replaces the list with the Add/Edit form in the same sheet.

Help is a wider two-pane reading surface: its page tree sits in a navigation region on the left and the article scrolls on its own on the right, while its title, close control and search stay fixed. The tree's page showing carries `aria-current="page"`; each group heading is a button with `aria-expanded` that shows or hides its pages; and search covers every help page. A `Good to know` section stays collapsed until its summary is opened, and opening a search result inside it expands that section.

### The Azure DevOps operations panel

The Azure DevOps operations panel is not in the drawer: it opens from the `ADO` button in the top bar, is centred horizontally over the grid at the same 12px inset below the top bar (`--drawer-inset`) and the same 12px reserved above the bottom edge as its cap, and is 46rem wide with `max-width: calc(100vw - 2 * var(--drawer-inset))`. Its height follows its content up to the cap, and a long body scrolls internally. It centres with auto margins rather than a translated left, so the entrance animation's transform never fights the centring.

### Surfaces, layering and focus

Every panel is a raised surface: `--panel-surface` (`#FFFFFF`), a 1px border in `--rule-strong`, and a two-layer ink shadow, with a full-viewport `.panel-layer` carrying the 30% `--ink` veil over the page behind it. The sticky footer paints the panel's own surface.

Small menus and popovers are not panels and keep their canvas surface, a 1px `--rule-strong` border, and no shadow or veil: they are Settings, Filter suggestions, sort menus, the operations panel's row actions menu, colour pickers, the Milestone Related projects list and the other fixed dropdowns.

The [settings drawer](../../GLOSSARY.md#settings-drawer), the centred operations panel and every [anchored panel](../../GLOSSARY.md#anchored-panel) share the same modal layer: clicking outside the panel or pressing `Esc` closes it, the grid cannot be clicked while it is open, and the dialog carries `aria-modal="true"` while the page behind it is inert and hidden from assistive technology. `Tab` and `Shift+Tab` stay inside the open panel, nested menus and popovers included, wrapping at its ends.

Focus returns by stable identity to the control that opened the panel: a record editor returns to the redrawn block, row header or rail row after Save, even when the record moved to another row, Person or Project, and a panel opened from the Settings menu returns to the Settings button. Opening a panel moves focus into it (the close control, or Help's search field), and the settings drawer slides and fades in from the right under the stylesheet's reduced-motion rule.
