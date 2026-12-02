// The Shape_Function (breadth design section 2): FFDec shape or text SVG -> Shape_JSON. Core: no node module, clock,
// randomness or locale call (Requirement 15.2). A pure function of its three inputs.
//
// Built so far (sub-task 10.4): the wrapper, nested `<g transform>`, `<use xlink:href>` resolved to `<defs>`, solid
// fills, one ShapePath per element in SVG order, holes through groupContours. Gradients (sub-task 10.6): built from
// gradientTransform, spreadMethod, stop-opacity and fx/fy; one that `fillIsDrawn(fill, caps)` rejects is left out of the
// Shape_JSON and returned as exactly one Named_Limit (decision D21). Bitmap fills (sub-task 10.7): the pattern supplies
// patternTransform, the decoded bytes (never re-encoded) and `ffdec:fill-bitmapId`; `images` is sorted by bitmapId with
// one entry per id; with `caps.bitmap` false the fill is a limit. Strokes (sub-task 10.5): cap, join, miter limit, width,
// colour and alpha are read; a miter-clip join, a gradient stroke, an unresolved stroke paint and a dash array are each
// returned as a `stroke-style` limit (decided F8), and so is a round join at a corner under 30 degrees (sub-tasks 28.1, 29.3). No limit is
// recorded for a cap, a bevel join at 10 degrees or wider, a miter join within its miter limit or a wider round corner
// (measured in 11.1 and 29.3). A plain miter join past its miter limit and a bevel join under 10 degrees are limits too
// (29.3 follow-up).
//
// Elements that cannot be read at all (malformed XML, path data outside M L H V Q C Z, non-finite numbers) are
// dropped without a limit: FFDec does not write them, and ShapeLimitKind has no kind for them.

import { XMLParser } from 'fast-xml-parser';
import {
  DRAWN_FILLS,
  type DrawnFills,
  fillIsDrawn,
  type GradientStop,
  type Mat6,
  type PathCmd,
  type ShapeJson,
  type ShapePath,
  type ShapeStroke,
} from '../../template/runtime/shapeJson';
import { groupContours } from './evenOdd';
import { bakeCmds, parsePathD } from './pathData';

export type ShapeLimitKind =
  | 'gradient-fill'
  | 'bitmap-fill'
  | 'gradient-spread'
  | 'gradient-focal'
  | 'bitmap-smoothing'
  | 'stroke-style'
  | 'text-metrics';

export interface ShapeLimit {
  kind: ShapeLimitKind;
  message: string;
}

export interface ShapeBuild {
  shape: ShapeJson;
  images: Array<{ bitmapId: number; ext: 'png' | 'jpg'; bytes: Uint8Array }>;
  limits: ShapeLimit[];
}

type Attrs = Readonly<Record<string, string>>;

interface El {
  tag: string;
  attrs: Attrs;
  children: El[];
}

/** The presentation properties that SVG inherits and this function reads. */
const INHERITED = [
  'fill',
  'fill-opacity',
  'stroke',
  'stroke-opacity',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
] as const;

type Inherited = Readonly<Record<(typeof INHERITED)[number], string | undefined>>;

const NO_STYLE: Inherited = {
  fill: undefined,
  'fill-opacity': undefined,
  stroke: undefined,
  'stroke-opacity': undefined,
  'stroke-width': undefined,
  'stroke-linecap': undefined,
  'stroke-linejoin': undefined,
  'stroke-miterlimit': undefined,
  'stroke-dasharray': undefined,
};

const IDENTITY: Mat6 = [1, 0, 0, 1, 0, 0];
const MAX_DEPTH = 64;
const NON_RENDERED = new Set(['defs', 'pattern', 'linearGradient', 'radialGradient', 'clipPath', 'mask', 'symbol']);

// ---- XML ----------------------------------------------------------------------------------------------------

const PARSER = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
});

function toEl(item: Record<string, unknown>): El | null {
  const tag = Object.keys(item).find((k) => k !== ':@' && k !== '#text' && !k.startsWith('?'));
  if (tag === undefined) return null;
  const raw = item[':@'];
  const attrs: Record<string, string> = Object.create(null) as Record<string, string>;
  if (typeof raw === 'object' && raw !== null) {
    for (const k of Object.keys(raw)) {
      const v = (raw as Record<string, unknown>)[k];
      if (k.startsWith('@_') && typeof v === 'string') attrs[k.slice(2)] = v;
    }
  }
  const kids = item[tag];
  const children: El[] = [];
  if (Array.isArray(kids)) {
    for (const k of kids) {
      if (typeof k === 'object' && k !== null) {
        const e = toEl(k as Record<string, unknown>);
        if (e !== null) children.push(e);
      }
    }
  }
  return { tag, attrs, children };
}

function parseSvg(svg: string): El | null {
  let doc: unknown;
  try {
    doc = PARSER.parse(svg);
  } catch {
    return null;
  }
  if (!Array.isArray(doc)) return null;
  for (const n of doc) {
    if (typeof n === 'object' && n !== null) {
      const e = toEl(n as Record<string, unknown>);
      if (e !== null && e.tag === 'svg') return e;
    }
  }
  return null;
}

function indexIds(el: El, into: Record<string, El>): void {
  const id = el.attrs.id;
  if (id !== undefined && into[id] === undefined) into[id] = el;
  for (const c of el.children) indexIds(c, into);
}

// ---- numbers, matrices, style ---------------------------------------------------------------------------------

function mul(p: Mat6, c: Mat6): Mat6 {
  return [
    p[0] * c[0] + p[2] * c[1],
    p[1] * c[0] + p[3] * c[1],
    p[0] * c[2] + p[2] * c[3],
    p[1] * c[2] + p[3] * c[3],
    p[0] * c[4] + p[2] * c[5] + p[4],
    p[1] * c[4] + p[3] * c[5] + p[5],
  ];
}

function numbers(s: string): number[] {
  return s
    .split(/[\s,]+/)
    .filter((t) => t !== '')
    .map(Number);
}

/** `matrix(...)`, `translate(...)` and `scale(...)`, in order; anything else is read as the identity. */
function parseTransform(s: string | undefined): Mat6 {
  if (s === undefined) return IDENTITY;
  let m: Mat6 = IDENTITY;
  const re = /([a-zA-Z]+)\s*\(([^)]*)\)/g;
  let hit: RegExpExecArray | null;
  while ((hit = re.exec(s)) !== null) {
    const n = numbers(hit[2]!);
    if (n.some((v) => !Number.isFinite(v))) continue;
    let t: Mat6 = IDENTITY;
    if (hit[1] === 'matrix' && n.length === 6) t = [n[0]!, n[1]!, n[2]!, n[3]!, n[4]!, n[5]!];
    else if (hit[1] === 'translate' && (n.length === 1 || n.length === 2)) t = [1, 0, 0, 1, n[0]!, n[1] ?? 0];
    else if (hit[1] === 'scale' && (n.length === 1 || n.length === 2)) t = [n[0]!, 0, 0, n[1] ?? n[0]!, 0, 0];
    m = mul(m, t);
  }
  return m;
}

/** A presentation property: the `style` declaration wins over the attribute, as in SVG. */
function prop(el: El, name: string): string | undefined {
  const style = el.attrs.style;
  if (style !== undefined) {
    let found: string | undefined;
    for (const decl of style.split(';')) {
      const i = decl.indexOf(':');
      if (i > 0 && decl.slice(0, i).trim() === name) found = decl.slice(i + 1).trim();
    }
    if (found !== undefined) return found;
  }
  const a = el.attrs[name];
  return a === undefined ? undefined : a.trim();
}

function hexColor(s: string): string | null {
  const v = s.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (short !== null) return `#${short[1]!}${short[1]!}${short[2]!}${short[2]!}${short[3]!}${short[3]!}`;
  return null;
}

function alphaOf(s: string | undefined): number {
  if (s === undefined) return 1;
  const v = Number(s);
  if (!Number.isFinite(v)) return 1;
  return Math.min(1, Math.max(0, v)) + 0;
}

function urlId(paint: string): string | null {
  const m = /^url\(\s*['"]?#([^'")\s]+)['"]?\s*\)/.exec(paint);
  return m === null ? null : m[1]!;
}

/** Every `image-rendering` value an element declares, in order (a style may repeat the property as FFDec does). */
function imageRendering(el: El): string[] {
  const out: string[] = [];
  const style = el.attrs.style;
  if (style !== undefined) {
    for (const decl of style.split(';')) {
      const i = decl.indexOf(':');
      if (i > 0 && decl.slice(0, i).trim() === 'image-rendering') out.push(decl.slice(i + 1).trim());
    }
  }
  const a = el.attrs['image-rendering'];
  if (a !== undefined) out.push(a.trim());
  return out;
}

/** Decodes `data:image/<mime>;base64,<data>`. Null for any other form, an unknown mime or empty bytes. */
function decodeDataUrl(href: string | undefined): { ext: 'png' | 'jpg'; bytes: Uint8Array } | null {
  if (href === undefined) return null;
  const m = /^\s*data:image\/([A-Za-z0-9.+-]+)\s*;\s*base64\s*,([\s\S]*)$/.exec(href);
  if (m === null) return null;
  const mime = m[1]!.toLowerCase();
  const ext = mime === 'png' ? 'png' : mime === 'jpeg' || mime === 'jpg' ? 'jpg' : null;
  if (ext === null) return null;
  let bin: string;
  try {
    bin = atob(m[2]!.replace(/\s+/g, ''));
  } catch {
    return null;
  }
  if (bin.length === 0) return null;
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { ext, bytes };
}

/**
 * Sub-task 29.3 (amends 28.1). Measured in this commit (design.md, "Strokes measurement table"): a round join
 * differs from the Reference_Frame at interior angles 7 and 15 degrees (2 px at width 2, 28 to 38 px at 10, 138 to 140 px
 * at 20) and is exact at 30, 45, 60, 75, 90 and 120 degrees at every width measured (2, 10, 20 px). The differences form
 * one threshold, independent of width, between 15 and 30 degrees, so a round join is named at every corner whose
 * interior angle is under 30 degrees.
 */
const ROUND_JOIN_LIMIT = 'approximated: round join at a corner under 30 degrees is not drawn exactly (2 to 140 px differ at 7 and 15 degrees, strokes 2 to 20 px wide)';
const SHARP_COS = -Math.cos((30 * Math.PI) / 180); // cos of the turning angle 150 degrees, that is an interior angle of 30 degrees

/**
 * 29.3 follow-up. Plain miter joins, measured with the 29.3 method (miterLimit 2.0, open path, 250 px legs, widths 2, 10,
 * 20 px; the SVG join was miter-clip, which is drawn as miter): differing pixels at 7 degrees 4, 96, 358; at 15 degrees
 * 4, 78, 332; at 30 degrees 4, 68, 246; at 45 degrees 2, 46, 188; exact (0, 0, 0) at 60 degrees, where the miter ratio
 * equals the limit. So a miter join is named at every corner whose miter ratio 1 / sin(interior angle / 2) is above the
 * stroke's miter limit; for limit 2.0 that is an interior angle under 60 degrees. Other limits were not measured.
 */
const MITER_JOIN_LIMIT = 'approximated: miter join at a corner past its miter limit is not drawn exactly (2 to 358 px differ at 7 to 45 degrees with miter limit 2.0, strokes 2 to 20 px wide; exact at 60 degrees; other limits and the boundary between 45 and 60 degrees were not measured)';
/** Cosine of the turn at a corner whose miter ratio equals limit, less a rounding margin so the boundary corner is not named. */
function miterCos(limit: number): number {
  return 2 / (limit * limit) - 1 - 1e-9;
}

/**
 * 29.3 follow-up. Bevel joins, measured with the 29.3 method (open path, flat caps, 250 px legs, widths 2, 10, 20 px; FFDec
 * writes a bevel as stroke-linejoin bevel): differing pixels at 3 degrees 6, 4, 0; at 5 degrees 2, 2, 2; at 7 degrees 0, 0,
 * 2; exact (0, 0, 0) at 10, 12, 15, 30, 45 and 60 degrees. So a bevel join is named at every corner whose interior angle is
 * under 10 degrees. Corners under 3 degrees were not measured, and the boundary between 7 and 10 degrees is not known.
 */
const BEVEL_JOIN_LIMIT = 'approximated: bevel join at a corner under 10 degrees is not drawn exactly (2 to 6 px differ at 3, 5 and 7 degrees, strokes 2 to 20 px wide; exact from 10 degrees up; the boundary between 7 and 10 degrees and corners under 3 degrees were not measured)';
const BEVEL_COS = -Math.cos((10 * Math.PI) / 180) - 1e-9; // turning angle 170 degrees, an interior angle of 10 degrees, less a rounding margin

type Vec = readonly [number, number];

/** Start and end direction of a segment from `p`, or null when it has no length. */
function segmentDirs(c: PathCmd, p: Vec): { dirs: [Vec, Vec]; end: Vec } | null {
  const pts: Vec[] = [];
  for (let i = 1; i + 1 < c.length; i += 2) pts.push([c[i] as number, c[i + 1] as number]);
  const end = pts[pts.length - 1];
  if (end === undefined) return null;
  const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1]];
  const nonZero = (v: Vec): boolean => Math.hypot(v[0], v[1]) > 1e-9;
  const from = [p, ...pts];
  let start: Vec | null = null;
  for (let i = 1; i < from.length && start === null; i++) if (nonZero(sub(from[i]!, p))) start = sub(from[i]!, p);
  let fin: Vec | null = null;
  for (let i = from.length - 1; i >= 1 && fin === null; i--) if (nonZero(sub(from[i]!, from[i - 1]!))) fin = sub(from[i]!, from[i - 1]!);
  if (start === null || fin === null) return null;
  return { dirs: [start, fin], end };
}

/** True when some corner of the subpaths turns by a cosine below maxCos (round join: an interior angle under 30 degrees). */
function hasSharpCorner(subpaths: readonly PathCmd[][], maxCos: number = SHARP_COS): boolean {
  for (const sp of subpaths) {
    const segs: Array<[Vec, Vec]> = [];
    let cur: Vec = [0, 0];
    let first: Vec = [0, 0];
    let closed = false;
    for (const c of sp) {
      if (c[0] === 'M') {
        cur = [c[1], c[2]];
        first = cur;
      } else if (c[0] === 'Z') {
        const s = segmentDirs(['L', first[0], first[1]], cur);
        if (s !== null) segs.push(s.dirs);
        cur = first;
        closed = true;
      } else {
        const s = segmentDirs(c, cur);
        if (s !== null) segs.push(s.dirs);
        cur = s !== null ? s.end : cur;
      }
    }
    if (cur[0] === first[0] && cur[1] === first[1]) closed = true;
    const turn = (a: Vec, b: Vec): number => (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(a[0], a[1]) * Math.hypot(b[0], b[1]));
    for (let i = 0; i + 1 < segs.length; i++) if (turn(segs[i]![1], segs[i + 1]![0]) < maxCos) return true;
    if (closed && segs.length > 1 && turn(segs[segs.length - 1]![1], segs[0]![0]) < maxCos) return true;
  }
  return false;
}

// ---- the builder ----------------------------------------------------------------------------------------------

class Builder {
  readonly paths: ShapePath[] = [];
  readonly limits: ShapeLimit[] = [];
  /** Images of the bitmap fills that were drawn, by bitmap id (the first bytes seen for an id win). */
  readonly images = new Map<number, { ext: 'png' | 'jpg'; bytes: Uint8Array }>();
  private fills = 0; // gradient and bitmap fills seen so far in this shape, drawn or not (the 1-based ordinal)
  private wrapperSeen = false;

  constructor(
    private readonly ids: Record<string, El>,
    private readonly caps: DrawnFills,
    private readonly placementScale: number = 1,
  ) {}

  walk(el: El, m: Mat6, inh: Inherited, depth: number, useStack: readonly string[]): void {
    if (depth > MAX_DEPTH || NON_RENDERED.has(el.tag)) return;
    switch (el.tag) {
      case 'svg':
        for (const c of el.children) this.walk(c, m, this.inherit(el, inh), depth + 1, useStack);
        return;
      case 'g': {
        let next = m;
        if (el.attrs.transform !== undefined) {
          if (!this.wrapperSeen) this.wrapperSeen = true; // the first transformed <g> is the shape origin
          else next = mul(m, parseTransform(el.attrs.transform));
        }
        const style = this.inherit(el, inh);
        for (const c of el.children) this.walk(c, next, style, depth + 1, useStack);
        return;
      }
      case 'use': {
        const href = el.attrs['xlink:href'] ?? el.attrs.href;
        if (href === undefined || !href.startsWith('#')) return;
        const id = href.slice(1);
        const target = this.ids[id];
        if (target === undefined || useStack.includes(id)) return;
        const next = mul(m, parseTransform(el.attrs.transform));
        const style = this.inherit(el, inh);
        const stack = [...useStack, id];
        // The referenced element is drawn in place; a referenced <g> contributes its own transform too.
        if (target.tag === 'g') {
          const own = mul(next, parseTransform(target.attrs.transform));
          const ts = this.inherit(target, style);
          for (const c of target.children) this.walk(c, own, ts, depth + 1, stack);
        } else {
          this.walk(target, next, style, depth + 1, stack);
        }
        return;
      }
      case 'path':
        this.path(el, m, inh);
        return;
      default:
        return;
    }
  }

  private inherit(el: El, inh: Inherited): Inherited {
    const next: Record<string, string | undefined> = {};
    for (const name of INHERITED) next[name] = prop(el, name) ?? inh[name];
    return next as Inherited;
  }

  private path(el: El, m: Mat6, inh: Inherited): void {
    const own = this.inherit(el, inh);
    const paint = own.fill ?? '#000000';
    let fill: ShapePath['fill'] = null;
    if (paint !== 'none') {
      const solid = hexColor(paint);
      if (solid === null) fill = this.nonSolidFill(el, paint, m);
      else fill = { kind: 'solid', color: solid, alpha: alphaOf(own['fill-opacity']) };
    }
    const stroke = this.strokeOf(own, m, el);
    if (fill === null && stroke === null) return;
    const d = el.attrs.d;
    if (d === undefined) return;
    let cmds: PathCmd[];
    try {
      cmds = bakeCmds(parsePathD(d), m);
    } catch {
      return;
    }
    if (cmds.some((c) => c.some((v) => typeof v === 'number' && !Number.isFinite(v)))) return;
    const subpaths: PathCmd[][] = [];
    for (const c of cmds) {
      if (c[0] === 'M') subpaths.push([c]);
      else subpaths[subpaths.length - 1]?.push(c);
    }
    if (subpaths.length === 0) return;
    if (stroke !== null && stroke.join === 'round' && hasSharpCorner(subpaths)) {
      this.limits.push({ kind: 'stroke-style', message: ROUND_JOIN_LIMIT });
    }
    // A plain miter join: drawn differently where the miter tip passes the stroke's own miter limit (29.3 follow-up).
    if (stroke !== null && own['stroke-linejoin'] === 'miter' && hasSharpCorner(subpaths, miterCos(stroke.miterLimit))) {
      this.limits.push({ kind: 'stroke-style', message: MITER_JOIN_LIMIT });
    }
    if (stroke !== null && stroke.join === 'bevel' && hasSharpCorner(subpaths, BEVEL_COS)) {
      this.limits.push({ kind: 'stroke-style', message: BEVEL_JOIN_LIMIT });
    }
    // A path without a fill keeps every subpath as its own outer contour (design section 2).
    const contours = fill === null ? subpaths.map((outer) => ({ outer, holes: [] })) : groupContours(subpaths);
    this.paths.push({ contours, fill, stroke });
  }

  /** The stroke of a path, or null. Records a `stroke-style` limit for every part it cannot keep as written. */
  private strokeOf(st: Inherited, m: Mat6, el: El): ShapeStroke | null {
    const paint = st.stroke;
    if (paint === undefined || paint === 'none') return null;
    const color = hexColor(paint);
    if (color === null) {
      this.limits.push({
        kind: 'stroke-style',
        message: urlId(paint) !== null ? 'gradient stroke is not drawn' : 'stroke paint is not resolved and is not drawn',
      });
      return null;
    }
    const dash = st['stroke-dasharray'];
    if (dash !== undefined && dash !== 'none' && dash !== '') {
      this.limits.push({ kind: 'stroke-style', message: 'approximated: dash array is not drawn, the stroke is solid' });
    }
    const joinText = st['stroke-linejoin'];
    let join: ShapeStroke['join'] = 'miter';
    // A round join is named per path in `path()`, where the corners are known.
    if (joinText === 'round' || joinText === 'bevel' || joinText === 'miter') join = joinText;
    else if (joinText !== undefined) {
      // F8: Pixi has no miter-clip join; it is drawn as miter. Any other unknown spelling is read the same way.
      this.limits.push({ kind: 'stroke-style', message: `approximated: ${joinText} join is drawn as miter` });
    }
    const capText = st['stroke-linecap'];
    const cap: ShapeStroke['cap'] = capText === 'round' || capText === 'square' ? capText : 'butt';
    const limit = Number(st['stroke-miterlimit'] ?? 4);
    const miterLimit = Number.isFinite(limit) ? Math.max(1, limit) : 4;
    const w = this.smallStrokeWidth(el) ?? Number(st['stroke-width'] ?? 1);
    const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])); // strokes scale with the baked transform
    const width = Number.isFinite(w) && w >= 0 ? w * scale : scale;
    return {
      color,
      alpha: alphaOf(st['stroke-opacity']),
      width: Number.isFinite(width) ? width + 0 : 1,
      cap,
      join,
      miterLimit: miterLimit + 0,
    };
  }

  /**
   * Width of a stroke thinner than one pixel when its shape is drawn enlarged, else null (the written width is kept).
   * FFDec writes such a stroke as `stroke-width="1.0"` and keeps the real one in `ffdec:original-stroke-width`, with
   * `ffdec:has-small-stroke="true"`: Flash draws a line never thinner than one screen pixel, and at scale 1 that is the
   * 1.0. A shape placed only at a larger scale would draw that 1.0 enlarged too (21 px under the scale 21 of one real
   * file), where Flash draws the real width enlarged, or one pixel if that is still thinner. So the width is the real
   * one, but at least 1 / placementScale, which is one pixel on screen at the smallest scale the shape is placed at.
   */
  private smallStrokeWidth(el: El): number | null {
    if (this.placementScale <= 1 || el.attrs['ffdec:has-small-stroke'] !== 'true') return null;
    const original = Number(el.attrs['ffdec:original-stroke-width']);
    if (!Number.isFinite(original) || original < 0) return null;
    return Math.min(1, Math.max(original, 1 / this.placementScale));
  }

  /**
   * A fill that is not a solid colour. A gradient that `fillIsDrawn` accepts is returned (with its finer limits); every
   * other gradient or bitmap fill is returned as null and named by exactly one Named_Limit (decision D21).
   */
  private nonSolidFill(el: El, paint: string, m: Mat6): ShapePath['fill'] {
    this.fills++;
    const n = this.fills;
    const id = urlId(paint);
    const target = id === null ? undefined : this.ids[id];
    if (target !== undefined && (target.tag === 'linearGradient' || target.tag === 'radialGradient')) {
      const g = this.gradient(target, m);
      if (g !== null && fillIsDrawn(g, this.caps)) {
        this.gradientLimits(g);
        return g;
      }
    }
    if (target !== undefined && target.tag === 'pattern') {
      const b = this.bitmap(el, target, m);
      if (b !== null && fillIsDrawn(b.fill, this.caps)) {
        if (!this.images.has(b.id)) this.images.set(b.id, b.image);
        for (const v of b.unknownSmoothing) {
          this.limits.push({ kind: 'bitmap-smoothing', message: `approximated: image-rendering ${v} is drawn smoothed (bitmap fill ${n})` });
        }
        return b.fill;
      }
    }
    this.undrawnFill(el, paint, n);
    return null;
  }

  /** The bitmap fill of a pattern, or null when the bitmap id or the image bytes cannot be read. */
  private bitmap(
    el: El,
    pattern: El,
    m: Mat6,
  ): {
    fill: Extract<ShapePath['fill'], { kind: 'bitmap' }>;
    id: number;
    image: { ext: 'png' | 'jpg'; bytes: Uint8Array };
    unknownSmoothing: string[];
  } | null {
    const idText = pattern.attrs['ffdec:fill-bitmapId'] ?? el.attrs['ffdec:fill-bitmapId'];
    if (idText === undefined || !/^[0-9]+$/.test(idText)) return null;
    const id = Number(idText);
    if (!Number.isSafeInteger(id)) return null;
    const imageEl = pattern.children.find((c) => c.tag === 'image');
    if (imageEl === undefined) return null;
    const image = decodeDataUrl(imageEl.attrs['xlink:href'] ?? imageEl.attrs.href);
    if (image === null) return null;
    const matrix = mul(m, parseTransform(pattern.attrs.patternTransform)).map((v) => v + 0) as Mat6;
    if (matrix.some((v) => !Number.isFinite(v))) return null;
    let smooth = true;
    const unknownSmoothing: string[] = [];
    let decided = false;
    for (const v of [...imageRendering(el), ...imageRendering(pattern), ...imageRendering(imageEl)]) {
      if (v === 'optimizeSpeed' || v === 'pixelated') {
        if (!decided) smooth = false;
        decided = true;
      } else if (v === 'optimizeQuality') {
        if (!decided) smooth = true;
        decided = true;
      } else if (!unknownSmoothing.includes(v)) {
        unknownSmoothing.push(v);
      }
    }
    return {
      fill: { kind: 'bitmap', image: `images/${id}.${image.ext}`, matrix, smooth },
      id,
      image,
      unknownSmoothing,
    };
  }

  /** The gradient as Shape_JSON, or null when it has fewer than two readable stops or a bad matrix. */
  private gradient(g: El, m: Mat6): Extract<ShapePath['fill'], { kind: 'gradient' }> | null {
    const stops: GradientStop[] = [];
    for (const s of g.children) {
      if (s.tag !== 'stop') continue;
      const color = hexColor(prop(s, 'stop-color') ?? '#000000');
      const offset = Number(s.attrs.offset ?? 0);
      if (color === null || !Number.isFinite(offset)) return null;
      stops.push({ offset: Math.min(1, Math.max(0, offset)) + 0, color, alpha: alphaOf(prop(s, 'stop-opacity')) });
    }
    if (stops.length < 2) return null;
    // Array.prototype.sort is stable, so equal offsets keep their SVG order.
    stops.sort((a, b) => a.offset - b.offset);
    // FFDec writes the SWF gradient square (x1/x2 = -819.2/819.2, r = 819.2) and puts the placement in
    // gradientTransform, so the transform is the whole matrix. The enclosing baked transform comes first.
    const matrix = mul(m, parseTransform(g.attrs.gradientTransform)).map((v) => v + 0) as Mat6;
    if (matrix.some((v) => !Number.isFinite(v))) return null;
    const sm = g.attrs.spreadMethod;
    const spread: 'pad' | 'reflect' | 'repeat' = sm === 'reflect' || sm === 'repeat' ? sm : 'pad';
    const type = g.tag === 'radialGradient' ? 'radial' : 'linear';
    const out: Extract<ShapePath['fill'], { kind: 'gradient' }> = { kind: 'gradient', type, matrix, stops, spread };
    if (type === 'radial' && g.attrs.fx !== undefined) {
      const fx = Number(g.attrs.fx);
      const fy = Number(g.attrs.fy ?? g.attrs.fx);
      const cx = Number(g.attrs.cx ?? 0);
      const cy = Number(g.attrs.cy ?? 0);
      // A focal point on the centre is a plain radial gradient.
      if (Number.isFinite(fx) && Number.isFinite(fy) && (fx !== cx || fy !== cy)) out.focal = { x: fx + 0, y: fy + 0 };
    }
    return out;
  }

  /** The finer limits of a drawn radial gradient (design 2, Requirement 8.4). Linear gradients record nothing. */
  private gradientLimits(g: Extract<ShapePath['fill'], { kind: 'gradient' }>): void {
    if (g.type !== 'radial') return;
    if (g.spread !== 'pad') {
      this.limits.push({ kind: 'gradient-spread', message: `radial gradient with spreadMethod ${g.spread} is not drawn` });
    }
    if (g.focal !== undefined) {
      this.limits.push({
        kind: 'gradient-focal',
        message: 'approximated: radial gradient focal point is drawn by the canvas gradient and not verified',
      });
    }
  }

  /** D21: one Named_Limit per gradient or bitmap fill, numbered by position among those fills of the shape. */
  private undrawnFill(el: El, paint: string, n: number): void {
    const id = urlId(paint);
    const target = id === null ? undefined : this.ids[id];
    if (target !== undefined && (target.tag === 'linearGradient' || target.tag === 'radialGradient')) {
      const stops = target.children.filter((c) => c.tag === 'stop').length;
      const type = target.tag === 'linearGradient' ? 'linear' : 'radial';
      this.limits.push({ kind: 'gradient-fill', message: `gradient fill ${n} is not drawn (${type}, ${stops} stops)` });
    } else if (target !== undefined && target.tag === 'pattern') {
      const image = target.attrs['ffdec:fill-bitmapId'] ?? el.attrs['ffdec:fill-bitmapId'];
      const readable = image !== undefined && /^[0-9]+$/.test(image);
      const label = !readable ? 'image unknown' : this.bitmap(el, target, IDENTITY) === null ? `image ${image}, bytes missing` : `image ${image}`;
      this.limits.push({ kind: 'bitmap-fill', message: `bitmap fill ${n} is not drawn (${label})` });
    } else if (id !== null && id.startsWith('PatternID')) {
      this.limits.push({ kind: 'bitmap-fill', message: `bitmap fill ${n} is not drawn (pattern unresolved)` });
    } else {
      this.limits.push({ kind: 'gradient-fill', message: `gradient fill ${n} is not drawn (paint unresolved)` });
    }
  }
}

function sortLimits(limits: ShapeLimit[]): ShapeLimit[] {
  const sorted = [...limits].sort((a, b) =>
    a.kind !== b.kind ? (a.kind < b.kind ? -1 : 1) : a.message < b.message ? -1 : a.message > b.message ? 1 : 0,
  );
  return sorted.filter((l, i) => i === 0 || l.kind !== sorted[i - 1]!.kind || l.message !== sorted[i - 1]!.message);
}

/**
 * Converts one FFDec SVG. Deterministic and total: it never throws, the Shape_JSON it returns is valid, and `limits`
 * is sorted by (kind, message) without duplicates. `caps` is what the backend draws: a gradient it does not draw is left
 * out and named (decision D21). `placementScale` is the smallest scale the shape is placed at (1 when unknown); it only
 * changes strokes thinner than one pixel (see smallStrokeWidth).
 */
export function svgToShapeJson(
  svg: string,
  _kind: 'shape' | 'text',
  caps: DrawnFills = DRAWN_FILLS,
  placementScale = 1,
): ShapeBuild {
  const root = parseSvg(svg);
  const empty: ShapeBuild = { shape: { formatVersion: 1, paths: [] }, images: [], limits: [] };
  if (root === null) return empty;
  const ids: Record<string, El> = Object.create(null) as Record<string, El>;
  indexIds(root, ids);
  const b = new Builder(ids, caps, Number.isFinite(placementScale) && placementScale > 0 ? placementScale : 1);
  b.walk(root, IDENTITY, NO_STYLE, 0, []);
  const images = [...b.images.entries()].sort((x, y) => x[0] - y[0]).map(([bitmapId, v]) => ({ bitmapId, ext: v.ext, bytes: v.bytes }));
  return { shape: { formatVersion: 1, paths: b.paths }, images, limits: sortLimits(b.limits) };
}
