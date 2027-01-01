---
type: Reference
title: Top bar
description: What the shared top bar on the Plan and Report pages lets you do, and the exact layout and wrapping rules it follows.
scope: Covers the shared bar on the Plan and Report pages: planning and report controls, filtering, scale and density, Undo/Redo and Settings. For what the wordmark's status means read [Save status](save-status.md); for the panels it opens read [Panels and drawer](panels-and-drawer.md).
---

# Top bar

## Short read

The top bar is the shared strip above the Plan and Report pages. It lets you switch pages, open Azure DevOps, filter the board, jump to Today, change the scale and density of the Timeline, step through changes with Undo and Redo, and open Settings, so the controls you reach for while working a plan stay together in one place.

## Using it

The left side carries the plan's identity: the PACT wordmark, the plan period and the save status beside the wordmark. The save status shows whether changes have reached the plan file; [Save status](save-status.md) covers how to read it.

The working controls sit to the right:

- `Plan` and `Report` switch between the two pages. The current page is marked on the switch.
- `ADO` opens the Azure DevOps operations panel when an Azure DevOps mapping is set up.
- The Filter narrows the board to matching People, Projects and Assignments. Its `in 3 areas` control chooses which of those the filter looks in.
- `Today` moves the Marker and the Timeline's view to today.
- The zoom buttons - `Day`, `Week`, `Sprint` and `Month` - change the scale of the Timeline.
- The row-height pair makes each Person's row taller or shorter.
- The Grid-spacing pair widens or narrows one day at the current zoom.
- Undo and Redo step back and forward through plan changes. They grey out when there is nothing to step to.
- The Settings glyph (`...`) opens the Settings menu, where `Help...` and the plan's settings live.

If the window is narrow, the controls wrap onto another row rather than disappearing, so every control stays reachable. Panels and dialogs open in the forms described on [Panels and drawer](panels-and-drawer.md).

## Good to know

Measurements, wrapping order and layout rules for the shared bar.

### The top bar

The identity (wordmark, plan period and save status) sits at the left of the first row. The controls follow in their original order: `Plan`/`Report`, `ADO`, the Filter, `Today`, the zoom group, the row-height pair, the Grid-spacing pair, Undo/Redo and the Settings glyph.

When the window has room for everything, the controls sit right-aligned on one row. When it does not, they wrap in that order into as many right-aligned rows as needed, so no control is hidden, clipped or scrolled sideways. The Filter keeps its 16rem input whenever its container is wide enough and shrinks only when the container is narrower.

The bar's rendered height is measured and sets `--bar-h`. The board below it, the settings drawer and the centred operations panel start under the bar it actually drew, so they neither overlap it, leave a gap below it, nor cap a panel against a stale bar height.

A report disables the controls that make grid moves or plan writes - `Today`, the row-height and Grid-spacing pairs, and Undo/Redo - while keeping the Filter, zoom, `ADO` and Settings live. Close a panel or the Settings menu with `Esc` or a press outside, and focus returns to the control that opened it.
