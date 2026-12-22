/*
 * PACT block labels: whether a block has room for its title, and how much of
 * it. The rule is about the room the block actually has - its measured box
 * against the label's measured width - never the zoom, and never the number of
 * days the block spans. A wide block shows its title at any scale, and a block
 * without room shows nothing rather than a fragment.
 *
 * A plain ES module with no imports, so the browser (public/app.js) and
 * `node --test` load exactly the same source. All measurements are pixels in
 * the label's own font: the caller measures, this decides.
 */

// The label as it is drawn: the part the Block label setting chooses, then the
// share of the Person. Both have to fit before the label is worth writing at
// all, because a bare percentage inside an unidentified block reads as noise -
// and the share is already in the Assignment popover and in the row header.
export const LABEL_SEPARATOR = " \u00b7 ";

// What marks a title that had to be cut.
export const ELLIPSIS = "\u2026";

// The months as the range label and the axis name them.
export const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul",
  "Aug", "Sep", "Oct", "Nov", "Dec"];

/*
 * The plan's own extent, named unambiguously from its two ISO dates: both
 * years when they differ ("Sep 2026 - Oct 2027"), a single year when the
 * months share one ("Sep - Oct 2026"), and a single month when the range is
 * one ("Sep 2026"). A year is never left to be inferred from the end alone.
 */
export function rangeLabel(startISO, endISO) {
  const startMonth = +startISO.slice(5, 7) - 1;
  const endMonth = +endISO.slice(5, 7) - 1;
  const startYear = startISO.slice(0, 4);
  const endYear = endISO.slice(0, 4);
  const startName = MONTHS_SHORT[startMonth];
  const endName = MONTHS_SHORT[endMonth];
  if (startYear !== endYear) return startName + " " + startYear + " - " + endName + " " + endYear;
  if (startMonth !== endMonth) return startName + " - " + endName + " " + startYear;
  return startName + " " + startYear;
}

// A cut title keeps at least this many characters. Below it the block would
// show a fragment with no name left in it, which is worse than showing nothing.
export const LABEL_MIN_CHARS = 3;

export function labelText(title, share) {
  return title + LABEL_SEPARATOR + share + "%";
}

/*
 * What a block's label names, as the Settings menu's Block label disclosure and
 * the agent tool set it: the Project's name, the Assignment's own name, both,
 * or nothing at all. Both is the default, naming the Assignment and its Project
 * together; `project` still names only the Project, as every block did before
 * an Assignment could have a name.
 */
export const BLOCK_LABEL_SETTINGS = ["project", "assignment", "both", "none"];
export const BLOCK_LABEL_DEFAULT = "both";

export const BLOCK_LABEL_LABELS = {
  project: "Project name",
  assignment: "Assignment name",
  both: "Both",
  none: "No labels"
};

export function isBlockLabel(value) {
  return BLOCK_LABEL_SETTINGS.indexOf(value) !== -1;
}

/*
 * The first part of a block's label, which is what the setting chooses: the
 * Share still follows it, so the label composes as labelText always has. A
 * nameless Assignment falls back to its Project's name rather than leaving the
 * block with a percentage alone - under `assignment` and under `both` alike, so
 * a plan that has not been named yet reads as it always did. `none` chooses no
 * label at all, so it returns nothing and the block draws no name or share. An
 * unknown setting reads as the default, as every other saved setting's does.
 */
export function blockTitle(setting, projectName, assignmentName) {
  const project = projectName == null ? "" : String(projectName);
  const name = typeof assignmentName === "string" ? assignmentName.trim() : "";
  if (setting === "none") return "";
  if (setting === "assignment") return name || project;
  if (setting === "both") {
    if (name && project) return name + LABEL_SEPARATOR + project;
    return name || project;
  }
  return project;
}

/*
 * What the native hover tooltip names first, by the setting: the block's drawn
 * title, except under `none`, which draws no label but still names its work in
 * the same full form `both` uses so the tooltip stays useful.
 */
export function hoverTitle(setting, projectName, assignmentName) {
  if (setting === "none") return blockTitle("both", projectName, assignmentName);
  return blockTitle(setting, projectName, assignmentName);
}

/*
 * The block's native title: the label, then the work item a marked block is
 * linked to, then the Assignment's note when it has one, each on a line of its
 * own. A newline is a second line in the native tooltip that renders it. The
 * note is written as stored - the panel's own field - but a note with nothing
 * in it, or only whitespace, adds no line at all.
 */
export function hoverText(title, share, note, workItem) {
  const name = title == null ? "" : String(title);
  // An empty title carries no name to put before the separator, so the share
  // stands alone rather than opening the tooltip with a stray separator.
  const lines = [name ? labelText(name, share) : String(share) + "%"];
  const item = workItem == null ? "" : String(workItem);
  if (item.trim()) lines.push(item);
  const text = note == null ? "" : String(note);
  if (text.trim()) lines.push(text);
  return lines.join("\n");
}

/*
 * What a block draws, given the room its label has and a `measure(text)` of
 * the drawn width of a string:
 *
 *   - `width` and `height` are the room the label has, in the label's own
 *     pixels, with the block's insets already taken off;
 *   - `textHeight` is the height one line of the label needs to be legible
 *     (its font size), so a short block draws nothing;
 *   - `title` and `share` are the Assignment's, as `labelText` draws them
 *     (under `none` the title is empty, so nothing is drawn at all);
 *   - `markWidth` is the room the linked record's glyph and its gap take, which
 *     every candidate label has to fit beside.
 *
 * The whole label is preferred. When only the title fits, the title is drawn
 * whole. When less than that fits, the title is cut to the longest prefix that
 * still leaves room for the ellipsis, and only when `minChars` characters
 * survive the cut. Anything less draws nothing at all.
 */
export function blockLabel(options) {
  const title = options.title == null ? "" : String(options.title);
  const measure = options.measure;
  const width = Number(options.width);
  const height = Number(options.height);
  const textHeight = Number(options.textHeight);
  const minChars = options.minChars == null ? LABEL_MIN_CHARS : options.minChars;
  const markWidth = Number(options.markWidth) > 0 ? Number(options.markWidth) : 0;
  if (!title || typeof measure !== "function") return "";
  if (!(width > 0) || !(height >= textHeight)) return "";
  const fits = function (text) { return measure(text) + markWidth <= width; };

  const full = labelText(title, options.share);
  if (fits(full)) return full;
  if (fits(title)) return title;

  for (let n = title.length - 1; n >= minChars; n--) {
    if (fits(title.slice(0, n) + ELLIPSIS)) {
      return title.slice(0, n) + ELLIPSIS;
    }
  }
  return "";
}

/* --- paper label collision geometry -------------------------------------- */

// The band one paper label needs above the block it names, in the label's own
// pixels.
export const OUTER_LABEL_BAND = 11;

/*
 * Whether two rectangles in the same coordinate space share any area. A label
 * that merely touches an edge is not a collision: a paper label sits directly
 * on top of its own block and touches it, and joined neighbours touch too.
 * All four edges must be given as numbers in one space (e.g. viewport pixels).
 */
export function rectsOverlap(a, b) {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
}

/*
 * The rectangle a paper label of `textWidth` occupies on the paper above a
 * block: anchored at the block's left edge and running right, as the
 * stylesheet draws it. `blockRect` is the block's own rectangle in the shared
 * space, and `band` is the height one paper label line takes.
 */
export function paperLabelRect(blockRect, textWidth, band = OUTER_LABEL_BAND) {
  return {
    left: blockRect.left,
    right: blockRect.left + textWidth,
    top: blockRect.top - band,
    bottom: blockRect.top
  };
}

/*
 * Whether a candidate label rectangle collides with anything already on the
 * grid: any block's box, any visible inside label, or any paper label already
 * accepted, in any row. `occupied` is a list of rectangles in the candidate's
 * own coordinate space.
 */
export function rectCollides(candidate, occupied) {
  for (let i = 0; i < occupied.length; i++) {
    if (rectsOverlap(candidate, occupied[i])) return true;
  }
  return false;
}
