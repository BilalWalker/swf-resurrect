// The result: "It lives." Four stat tiles with a painted icon (the number always printed), the original (in
// Ruffle) beside the converted project, then the autopsy (fidelity report),
// what stayed in the grave (unsupported features and classes) and the grimoire (source).
import type { JobOutcome, JobSummary, ResultSummary, ScoreSummary } from '../../shared/api';
import { jobUrl } from './api';
import { EKG } from './art';
import { h, pct, svg } from './dom';

/** The painted icon of a stat tile (brief 3): decoration only, the title says what the tile is. */
function tileIcon(name: 'moon' | 'eye' | 'books' | 'tombstone', dim = false): HTMLImageElement {
  return h('img', {
    class: `tile-icon${dim ? ' is-dim' : ''}`,
    src: `/art/tile-${name}.webp`,
    alt: '',
    width: '64',
    height: '64',
    decoding: 'async',
    'aria-hidden': 'true',
  });
}
import { renderGrimoire } from './grimoire';
import { reasonText } from './labels';
import { groupUnsupported, type GraveGroup } from './graveGroups';
import { graveTileText, isAvm1Run, resultHeadline, stageAspect, stageNotRun, stageSize, unwrapLine, wasMeasured } from './outcomeText';
import { decorate } from './decor';
import { gapPanel } from './outcomeView';
import { playerPair } from './players';

function gauge(title: string, measures: string, score: ScoreSummary | null, missing: string, icon: 'moon' | 'eye', none = 'not compared'): HTMLElement {
  const value = score?.value ?? null;
  const reasons = score === null ? [] : score.reasons;
  const text = value === null ? none : pct(value);
  return h(
    'figure',
    { class: `gauge${value === null ? ' is-none' : ''}`, 'aria-label': `${title}: ${text}` },
    tileIcon(icon, value === null),
    h(
      'figcaption',
      {},
      h('span', { class: 'gauge-title' }, title),
      h('span', { class: 'gauge-value' }, text),
      h('span', { class: 'gauge-measures' }, measures),
      value !== null && score?.basis ? h('span', { class: 'gauge-basis' }, score.basis) : null,
      value === null && score === null ? h('span', { class: 'gauge-basis' }, missing) : null,
      ...(value === null
        ? reasons.map((r) => h('span', { class: 'gauge-basis' }, reasonText(r), ' ', h('code', {}, r)))
        : []),
    ),
  );
}

/**
 * One class count per page: with the engine's numbers the tile shows "translated of candidates", the
 * same figure as the gap panel. Without them (numbers: null, or a job from before the Outcome_File)
 * it falls back to the translation report's total.
 */
function classesTile(r: ResultSummary, o: JobOutcome | null): HTMLElement {
  const n = o?.numbers ?? null;
  // An ActionScript 1/2 run counts its scripts where an AS3 run counts classes.
  const title = isAvm1Run(o, r.classes) ? 'Scripts translated' : 'Classes translated';
  const plural = (k: number, w: string): string => `${k} ${w}${k === 1 ? '' : 's'}`;
  if (n !== null) {
    return h(
      'div',
      { class: 'tile' },
      tileIcon('books'),
      h('span', { class: 'tile-title' }, title),
      h('span', { class: 'tile-value' }, `${n.translatedClasses} of ${n.candidateClasses}`),
      h(
        'span',
        { class: 'tile-sub' },
        `${n.cleanClasses} clean · ${n.looseClasses} loose · ${n.unsupportedClasses} unsupported · ${n.omittedClasses} omitted`,
        h('br'),
        plural(n.typeErrors, 'type error'),
      ),
    );
  }
  const c = r.classCounts;
  return h(
    'div',
    { class: 'tile' },
    tileIcon('books', c === null),
    h('span', { class: 'tile-title' }, title),
    h('span', { class: 'tile-value' }, c === null ? 'none reported' : String(c.total)),
    c === null
      ? h('span', { class: 'tile-sub' }, 'No translation report was written.')
      : h(
          'span',
          { class: 'tile-sub' },
          `${c.clean} clean · ${c.loose} loose · ${c.unsupported} unsupported · ${c.omitted} omitted`,
          h('br'),
          `${plural(c.typeErrors, 'type error')}${c.overridden > 0 ? ` · ${plural(c.overridden, 'handwritten override')}` : ''}`,
        ),
  );
}

function graveTile(r: ResultSummary, show: () => void): HTMLElement {
  const entries = r.unsupported?.length ?? null;
  // The number is the count of rows the list shows; the line under it gives the count of entries when they differ.
  const n = r.unsupported === null ? null : groupUnsupported(r.unsupported).length;
  return h(
    'div',
    { class: 'tile' },
    tileIcon('tombstone', n === null),
    h('span', { class: 'tile-title' }, 'Stayed in the grave'),
    h('span', { class: 'tile-value' }, n === null ? 'not listed' : String(n)),
    h(
      'span',
      { class: 'tile-sub' },
      graveTileText(n, entries ?? 0),
      n !== null && n > 0 ? h('button', { type: 'button', class: 'linkish', onclick: show }, 'See the list') : null,
    ),
  );
}

function autopsy(job: JobSummary): HTMLElement {
  if (!job.artifacts.report) {
    const notRun = stageNotRun(job, 'verify');
    if (notRun !== undefined) {
      return h('p', { class: 'muted' }, `No autopsy was performed: the verify stage was not run for this file, so it was not compared with the original.${notRun.reason === null ? '' : ` The pipeline said: ${notRun.reason}`}`);
    }
    return h('p', { class: 'muted' }, 'No autopsy was performed: the verify stage wrote no fidelity report for this run.');
  }
  return h(
    'div',
    {},
    h(
      'p',
      { class: 'muted' },
      'The coroner’s report, written by the verify stage: frame-by-frame image comparison with difference images, and the behaviour trace comparison. ',
      h('a', { href: jobUrl.report(job.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open it in a new tab'),
      '.',
    ),
    h('iframe', { class: 'report-frame', src: jobUrl.report(job.id), title: 'Fidelity report', sandbox: '', referrerpolicy: 'no-referrer' }),
  );
}

/** One place as text; several as a count that opens to the full list, so no place is hidden. */
function graveWhere(g: GraveGroup): HTMLElement | string {
  if (g.count === 1) return g.places[0] ?? '—';
  const label = `${g.count} places`;
  if (g.places.length === 0) return label;
  return h('details', { class: 'grave-places' }, h('summary', {}, label), h('ul', {}, ...g.places.map((p) => h('li', {}, p))));
}

function grave(r: ResultSummary, avm1: boolean): HTMLElement {
  const list = r.unsupported;
  const unsupported =
    list === null
      ? h('p', { class: 'muted' }, 'No unsupported-features list was written for this run.')
      : list.length === 0
        ? h('p', {}, 'Nothing stayed in the grave: the pipeline listed no unsupported features.')
        : h(
            'div',
            { class: 'table-wrap' },
            h(
              'table',
              {},
              h('caption', { class: 'sr-only' }, 'Unsupported features'),
              h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Kind'), h('th', { scope: 'col' }, 'Where'), h('th', { scope: 'col' }, 'What the pipeline says'))),
              h(
                'tbody',
                {},
                ...groupUnsupported(list).map((g) =>
                  h(
                    'tr',
                    {},
                    h('td', {}, h('code', {}, g.kind)),
                    h('td', { class: 'mono' }, graveWhere(g)),
                    h('td', {}, g.message),
                  ),
                ),
              ),
            ),
          );
  const classes =
    r.classes.length === 0
      ? h('p', { class: 'muted' }, avm1 ? 'No scripts were reported.' : 'No classes were reported.')
      : h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            {},
            h('caption', { class: 'sr-only' }, avm1 ? 'Translated scripts' : 'Translated classes'),
            h(
              'thead',
              {},
              h(
                'tr',
                {},
                h('th', { scope: 'col' }, avm1 ? 'Script' : 'Class'),
                h('th', { scope: 'col' }, 'Status'),
                h('th', { scope: 'col' }, 'File'),
                h('th', { scope: 'col', class: 'num' }, 'Diagnostics'),
                h('th', { scope: 'col', class: 'num' }, 'Type errors'),
              ),
            ),
            h(
              'tbody',
              {},
              ...r.classes.map((c) =>
                h(
                  'tr',
                  {},
                  h('td', { class: 'mono' }, c.className),
                  h(
                    'td',
                    {},
                    h('span', { class: `status is-${c.status}` }, c.status),
                    c.omitted ? h('span', { class: 'status is-omitted' }, 'omitted') : null,
                    c.overridden ? h('span', { class: 'status' }, 'handwritten') : null,
                  ),
                  h('td', { class: 'mono' }, c.path ?? '—'),
                  h('td', { class: 'num mono' }, String(c.diagnostics)),
                  h('td', { class: 'num mono' }, String(c.typeErrors)),
                ),
              ),
            ),
          ),
        );
  return h(
    'div',
    {},
    h('h4', {}, 'Unsupported features'),
    unsupported,
    h('h4', {}, avm1 ? 'Scripts' : 'Classes'),
    h(
      'p',
      { class: 'muted small' },
      'clean: translated without loose typing · loose: translated with some dynamic (any) typing · unsupported: uses something the translator cannot express · omitted: left out of the class registry.',
    ),
    classes,
  );
}

interface TabDef {
  id: string;
  label: string;
  /** The gold line icon beside the label (decorative). */
  icon: 'magnifier' | 'grave-cross' | 'grimoire';
  render(panel: HTMLElement): void;
}

function tabs(defs: TabDef[], prefix: string): { el: HTMLElement; select(id: string): void } {
  const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Result details' });
  const panels = h('div', { class: 'tab-panels' });
  const rendered = new Set<string>();
  const buttons: HTMLButtonElement[] = [];
  const panelEls: HTMLElement[] = [];
  const select = (id: string, focus = false): void => {
    defs.forEach((d, i) => {
      const on = d.id === id;
      buttons[i].setAttribute('aria-selected', String(on));
      buttons[i].tabIndex = on ? 0 : -1;
      panelEls[i].hidden = !on;
      if (on && !rendered.has(d.id)) {
        rendered.add(d.id);
        d.render(panelEls[i]);
      }
      if (on && focus) buttons[i].focus();
    });
  };
  defs.forEach((d, i) => {
    const b = h(
      'button',
      { type: 'button', role: 'tab', id: `${prefix}-tab-${d.id}`, 'aria-controls': `${prefix}-panel-${d.id}` },
      h('img', { class: 'tab-icon', src: `/art/icon-${d.icon}.webp`, alt: '', width: '22', height: '22', decoding: 'async', 'aria-hidden': 'true' }),
      d.label,
    );
    b.addEventListener('click', () => select(d.id));
    b.addEventListener('keydown', (e) => {
      const k = e.key;
      let j = -1;
      if (k === 'ArrowRight') j = (i + 1) % defs.length;
      else if (k === 'ArrowLeft') j = (i - 1 + defs.length) % defs.length;
      else if (k === 'Home') j = 0;
      else if (k === 'End') j = defs.length - 1;
      if (j >= 0) {
        e.preventDefault();
        select(defs[j].id, true);
      }
    });
    buttons.push(b);
    list.append(b);
    const p = h('div', { class: 'tab-panel', role: 'tabpanel', id: `${prefix}-panel-${d.id}`, 'aria-labelledby': `${prefix}-tab-${d.id}`, tabindex: '0' });
    panelEls.push(p);
    panels.append(p);
  });
  select(defs[0].id);
  return { el: h('div', { class: 'details' }, list, panels), select: (id) => select(id, true) };
}

export function renderResult(container: HTMLElement, job: JobSummary, deps: { rerun(): void }): void {
  const r: ResultSummary = job.results ?? { stage: null, overallMatch: null, traceScore: null, classCounts: null, classes: [], unsupported: null };
  const alive = job.status === 'succeeded';
  const defs: TabDef[] = [];
  if (alive || job.artifacts.report) defs.push({ id: 'autopsy', label: 'Autopsy (fidelity report)', icon: 'magnifier', render: (p) => p.replaceChildren(autopsy(job)) });
  defs.push({ id: 'grave', label: 'What stayed in the grave', icon: 'grave-cross', render: (p) => p.replaceChildren(grave(r, isAvm1Run(job.outcome, r.classes))) });
  if (alive && job.artifacts.sourceFiles > 0) defs.push({ id: 'grimoire', label: 'Grimoire (source)', icon: 'grimoire', render: (p) => renderGrimoire(p, job.id, r.classes) });
  const t = tabs(defs, `r-${job.id.slice(0, 6)}`);

  if (!alive) {
    container.replaceChildren(
      h('section', { class: 'panel result is-remains', 'aria-labelledby': 'remains-title' }, h('h2', { id: 'remains-title' }, 'Remains recovered before the failure'), t.el),
    );
    return;
  }

  const gaps = gapPanel(job);
  const head = resultHeadline(job.name, job.outcome, wasMeasured(job.stages.find((s) => s.key === 'verify'), job.results));
  // Without a fidelity report the gauges say why: the verify stage was not run, or it wrote none.
  const verifyNotRun = stageNotRun(job, 'verify') !== undefined;
  const missing = verifyNotRun ? 'Not measured: the verify stage was not run for this file.' : 'No fidelity report was written.';
  const none = verifyNotRun ? 'not run' : 'not compared';
  const unwrap = unwrapLine(job.outcome);
  container.replaceChildren(
    h(
      'section',
      { class: 'result', 'aria-labelledby': 'alive-title' },
      h(
        'header',
        { class: 'alive' },
        h(
          'div',
          { class: 'alive-text' },
          h('h2', { id: 'alive-title', class: `alive-title is-${head.tone}`, tabindex: '-1' }, head.title),
          h('p', { class: 'alive-sub' }, head.sub),
          unwrap !== null ? h('p', { class: 'alive-unwrap' }, unwrap) : null,
        ),
        svg(EKG),
        h(
          'div',
          { class: 'actions result-actions' },
          job.artifacts.project
            ? h('a', { class: 'btn btn-primary', href: jobUrl.zip(job.id), download: '' }, 'Take the body home (.zip)')
            : null,
          h('button', { type: 'button', class: 'btn', onclick: deps.rerun }, 'Re-run'),
          h('a', { class: 'btn', href: '#/' }, 'Raise another'),
        ),
      ),
      gaps,
      h(
        'div',
        { class: 'vitals', role: 'group', 'aria-label': 'Soul match and counts' },
        gauge('Overall match', 'Mean pixel match over sampled frames', r.overallMatch, missing, 'moon', none),
        gauge('Trace score', 'Trace lines matched in a replay', r.traceScore, missing, 'eye', none),
        classesTile(r, job.outcome),
        graveTile(r, () => t.select('grave')),
      ),
      playerPair(job, stageAspect(r.stage, job.outcome), stageSize(r.stage, job.outcome)),
      t.el,
    ),
  );
  const vitals = container.querySelector<HTMLElement>('.vitals');
  if (vitals !== null) decorate(vitals, 'vitals');
  decorate(t.el, 'report');
}
