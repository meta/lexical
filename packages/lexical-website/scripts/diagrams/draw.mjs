/**
 * Copyright (c) Meta Platforms, Inc. and affiliates.
 *
 * This source code is licensed under the MIT license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

// The shapes every diagram in static/img/diagrams/ is drawn with, placed by
// hand: a group, a box, a store (a cylinder), a pill, an arrow and a line.
// Each diagram's module (scripts/diagrams/<name>.mjs) places them once per
// layout, `wide` for the docs' column and `narrow` for a phone's, and `draw`
// writes each layout twice, light and dark, as plain strings that are the
// same on every machine, so the check (scripts/diagrams.mjs --check) can
// compare them with what is committed. The kit follows the one Twinstate's
// docs use (github.com/zurfyx/twinstate, scripts/diagrams/draw.js).

/**
 * The colours of each scheme: lexical.dev's blue and Infima's greys, a step
 * stronger, as a line on a drawing needs more weight than one on the page.
 */
export const palettes = {
  dark: {
    accent: '#76b6ff',
    accentFill: '#14263b',
    box: '#1b1b1d',
    edge: '#8d9196',
    group: '#242526',
    halo: '#1b1b1d',
    label: '#9bcaff',
    stroke: '#444950',
    text: '#b4b8bf',
    title: '#e3e3e3',
  },
  light: {
    accent: '#067aff',
    accentFill: '#e6f2ff',
    box: '#ffffff',
    edge: '#8d949e',
    group: '#f5f6f7',
    halo: '#ffffff',
    label: '#0a5fc2',
    stroke: '#d4d8de',
    text: '#525860',
    title: '#1c1e21',
  },
};

// The docs' own font stack: an image cannot load the page's fonts.
const font =
  "system-ui, -apple-system, 'Segoe UI', Roboto, Ubuntu, Cantarell, 'Noto Sans', sans-serif";
const lineHeight = 17;

/**
 * Every wide drawing's width: the Diagram component shows it where the docs'
 * column is at least this wide, and the narrow one, at most NARROW_MAX (a
 * 390px phone's column), elsewhere.
 */
export const WIDE = 700;
export const NARROW_MAX = 350;

/**
 * Whether a line of text fits a width, in the widest font a reader may get.
 * An SVG shown as an image uses the system's sans-serif; the widest of them,
 * DejaVu Sans (as wide as Verdana, measured in Chromium), averages under
 * 0.56em a glyph.
 * @param {string} text
 * @param {number} size the font size, in pixels
 * @param {number} width
 */
export const fits = (text, size, width) =>
  [...text].length * size * 0.56 <= width;

/** @param {string} text */
const escape = text =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/**
 * @typedef {[number, number]} Point
 * @typedef {object} Canvas
 * @property {(x: number, y: number, w: number, h: number, title: string, options?: {dashed?: boolean}) => void} group
 *   A labelled area holding other shapes; `dashed` for one inside another.
 * @property {(x: number, y: number, w: number, h: number, title: string, lines?: string[], options?: {accent?: boolean}) => void} box
 *   A box with a title and lines of text; `accent` marks the one the diagram
 *   is about.
 * @property {(x: number, y: number, w: number, h: number, title: string, lines?: string[]) => void} store
 *   Storage, as a cylinder.
 * @property {(x: number, y: number, w: number, h: number, title: string, line: string) => void} pill
 *   A channel, its text centred.
 * @property {(points: Point[], label?: {text: string, at: Point, end?: boolean, inside?: boolean}, options?: {dashed?: boolean}) => void} arrow
 *   Straight segments through `points`, with a head at the last; a label
 *   starts at `at`, or ends there with `end`, on a halo of the page, or of
 *   a group with `inside`. `dashed` for a path that is not taken.
 * @property {(points: Point[]) => void} line A connection with no direction.
 *
 * @typedef {object} Layout
 * @property {number} width
 * @property {number} height
 * @property {(canvas: Canvas) => void} place
 *
 * @typedef {object} Diagram
 * @property {string} title What it shows, in a few words.
 * @property {string} description Everything it shows, in sentences: the
 *   drawing's <desc>, and its embed's alt text, word for word.
 * @property {Layout} wide Exactly WIDE wide.
 * @property {Layout} narrow At most NARROW_MAX wide.
 */

/**
 * One layout of a diagram, drawn in each palette, with the problems its
 * shapes have: text that may not fit, and shapes past the drawing's edge.
 * @param {Diagram} diagram
 * @param {Layout} layout
 */
export function drawLayout({title, description}, {width, height, place}) {
  // Each shape is kept as a function of its palette's arrowhead id, so both
  // files are written from one placement. Three layers, drawn in order:
  // areas and boxes, then arrows, then the group titles and the arrows'
  // labels, each on a halo of what is behind it, so a line passing behind
  // breaks cleanly.
  /** @type {(() => string)[]} */
  const parts = [];
  /** @type {(() => string)[]} */
  const edges = [];
  /** @type {(() => string)[]} */
  const labels = [];
  /** @type {string[]} */
  const problems = [];
  const room = (
    /** @type {string[]} */ values,
    /** @type {number} */ size,
    /** @type {number} */ available,
  ) => {
    for (const value of values) {
      if (!fits(value, size, available)) {
        problems.push(`"${value}" may not fit its shape`);
      }
    }
  };
  const within = (
    /** @type {string} */ what,
    /** @type {number} */ x0,
    /** @type {number} */ y0,
    /** @type {number} */ x1,
    /** @type {number} */ y1,
  ) => {
    if (x0 < 0 || y0 < 0 || x1 > width || y1 > height) {
      problems.push(`${what} reaches past the drawing's edge`);
    }
  };
  const text = (
    /** @type {number} */ x,
    /** @type {number} */ y,
    /** @type {string} */ names,
    /** @type {number} */ size,
    /** @type {string} */ value,
    anchor = 'start',
    layer = parts,
  ) => {
    const w = [...value].length * size * 0.56;
    const x0 = anchor === 'start' ? x : anchor === 'middle' ? x - w / 2 : x - w;
    within(`"${value}"`, x0, y - size, x0 + w, y + 4);
    layer.push(
      () =>
        `<text class="${names}" x="${x}" y="${y}"${anchor === 'start' ? '' : ` text-anchor="${anchor}"`}>${escape(value)}</text>`,
    );
  };
  const lines = (
    /** @type {number} */ x,
    /** @type {number} */ y,
    /** @type {string[]} */ values,
    anchor = 'start',
  ) =>
    values.forEach((value, i) =>
      text(x, y + i * lineHeight, 'line', 12, value, anchor),
    );
  const path = (/** @type {Point[]} */ points) =>
    `M${points.map(([x, y]) => `${x} ${y}`).join(' L')}`;
  const points = (/** @type {string} */ what, /** @type {Point[]} */ list) => {
    for (const [x, y] of list) {
      within(what, x, y, x, y);
    }
  };

  /** @type {Canvas} */
  const canvas = {
    arrow(list, label, {dashed = false} = {}) {
      points('an arrow', list);
      edges.push(
        () =>
          `<path class="${dashed ? 'edge dashed' : 'edge'}" d="${path(list)}" marker-end="url(#head)"/>`,
      );
      if (label) {
        text(
          label.at[0],
          label.at[1],
          label.inside ? 'edge-label inside' : 'edge-label',
          11.5,
          label.text,
          label.end ? 'end' : 'start',
          labels,
        );
      }
    },
    box(x, y, w, h, label, body = [], {accent = false} = {}) {
      room([label], 13, w - 24);
      room(body, 12, w - 24);
      within(`"${label}"`, x, y, x + w, y + h);
      parts.push(
        () =>
          `<rect class="${accent ? 'box accent' : 'box'}" x="${x}" y="${y}" width="${w}" height="${h}" rx="8"/>`,
      );
      text(x + 12, y + 22, accent ? 'title accent' : 'title', 13, label);
      lines(x + 12, y + 40, body);
    },
    group(x, y, w, h, label, {dashed = false} = {}) {
      room([label], 12.5, w - 28);
      within(`"${label}"`, x, y, x + w, y + h);
      parts.push(
        () =>
          `<rect class="${dashed ? 'group inner' : 'group'}" x="${x}" y="${y}" width="${w}" height="${h}" rx="12"/>`,
      );
      text(x + 14, y + 22, 'group-title', 12.5, label, 'start', labels);
    },
    line(list) {
      points('a line', list);
      edges.push(() => `<path class="edge" d="${path(list)}"/>`);
    },
    pill(x, y, w, h, label, line) {
      room([label], 13, w - h);
      room([line], 12, w - h);
      within(`"${label}"`, x, y, x + w, y + h);
      parts.push(
        () =>
          `<rect class="box accent" x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}"/>`,
      );
      text(x + w / 2, y + h / 2 - 3, 'title', 13, label, 'middle');
      text(x + w / 2, y + h / 2 + 14, 'line', 12, line, 'middle');
    },
    store(x, y, w, h, label, body = []) {
      room([label], 13, w - 24);
      room(body, 12, w - 24);
      within(`"${label}"`, x, y, x + w, y + h);
      const ry = 7;
      parts.push(
        () =>
          `<path class="box" d="M${x} ${y + ry} a${w / 2} ${ry} 0 0 1 ${w} 0 v${h - 2 * ry} a${w / 2} ${ry} 0 0 1 ${-w} 0 z"/>`,
      );
      parts.push(
        () =>
          `<path class="rim" d="M${x} ${y + ry} a${w / 2} ${ry} 0 0 0 ${w} 0"/>`,
      );
      text(x + 12, y + 32, 'title', 13, label);
      lines(x + 12, y + 50, body);
    },
  };
  place(canvas);

  /** The rules for one palette. */
  const rules = (/** @type {typeof palettes.light} */ c) =>
    /** @type {[string, string][]} */ ([
      ['.group', `fill:${c.group};stroke:${c.stroke}`],
      ['.inner', 'fill:none;stroke-dasharray:4 4'],
      ['.box', `fill:${c.box};stroke:${c.stroke}`],
      ['.box.accent', `fill:${c.accentFill};stroke:${c.accent}`],
      ['.rim', `fill:none;stroke:${c.stroke}`],
      [
        '.group-title',
        `font-size:12.5px;font-weight:600;fill:${c.text};paint-order:stroke;stroke:${c.group};stroke-width:6px;stroke-linejoin:round`,
      ],
      ['.title', `font-size:13px;font-weight:600;fill:${c.title}`],
      ['.title.accent', `fill:${c.label}`],
      ['.line', `font-size:12px;fill:${c.text}`],
      ['.edge', `fill:none;stroke:${c.edge};stroke-width:1.4`],
      ['.edge.dashed', 'stroke-dasharray:5 4'],
      ['.head', `fill:${c.edge}`],
      [
        '.edge-label',
        `font-size:11.5px;font-weight:500;fill:${c.label};paint-order:stroke;stroke:${c.halo};stroke-width:5px;stroke-linejoin:round`,
      ],
      ['.edge-label.inside', `stroke:${c.group}`],
    ])
      .map(([selector, style]) => `${selector}{${style}}`)
      .join('\n');
  const body = () =>
    [...parts, ...edges, ...labels].map(shape => shape()).join('\n');
  // The arrowhead's colour is written on it too, for a viewer that does not
  // style a marker's contents.
  const file = (/** @type {typeof palettes.light} */ c) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-labelledby="title desc" font-family="${escape(font)}">
<title id="title">${escape(title)}</title>
<desc id="desc">${escape(description)}</desc>
<style>
${rules(c)}
</style>
<defs><marker id="head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path class="head" fill="${c.edge}" d="M0 0 L10 5 L0 10 z"/></marker></defs>
${body()}
</svg>
`;
  return {dark: file(palettes.dark), light: file(palettes.light), problems};
}

/**
 * A diagram, drawn: its four files, by name suffix, and its problems.
 * @param {Diagram} diagram
 */
export function draw(diagram) {
  /** @type {string[]} */
  const problems = [];
  if (!diagram.title || !diagram.description) {
    problems.push('a diagram needs a title and a description');
  }
  const wide = drawLayout(diagram, diagram.wide);
  const narrow = drawLayout(diagram, diagram.narrow);
  if (diagram.wide.width !== WIDE) {
    problems.push(`wide: ${diagram.wide.width}px, not ${WIDE}px`);
  }
  if (diagram.narrow.width > NARROW_MAX) {
    problems.push(`narrow: ${diagram.narrow.width}px, past ${NARROW_MAX}px`);
  }
  problems.push(
    ...wide.problems.map(p => `wide: ${p}`),
    ...narrow.problems.map(p => `narrow: ${p}`),
  );
  return {
    files: {
      '.dark.svg': wide.dark,
      '.narrow.dark.svg': narrow.dark,
      '.narrow.svg': narrow.light,
      '.svg': wide.light,
    },
    problems,
  };
}
