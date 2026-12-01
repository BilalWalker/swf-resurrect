// The resurrection ritual: one row per pipeline stage, with its line icon, marked in order as the
// CLI reports each stage. The ritual name is decoration; the real stage name, status and the CLI's own numbers
// are always shown next to it.
import type { JobSummary, StageKey, StageState } from '../../shared/api';
import { MOON_PHASES, type MoonPhase } from './art';
import { announce, h } from './dom';
import { NOT_RUN_TEXT, RITES, STAGE_ICONS, STATUS_TEXT, notRunDetail } from './labels';
import { stageNotRun } from './outcomeText';

/**
 * One moon of the row: the owner's painted phase (art/moon-<phase>.webp, cut from one sheet with its
 * green ring by web/scripts/build-art.py), 24 px, the full moon 28 px. Decorative.
 */
export function moonImg(phase: MoonPhase): HTMLImageElement {
  const size = String(phase === 'full' ? 28 : 24);
  return h('img', { class: `moon-phase is-${phase}`, src: `/art/moon-${phase}.webp`, alt: '', width: size, height: size, decoding: 'async', 'aria-hidden': 'true' });
}

interface RiteNodes {
  li: HTMLLIElement;
  status: HTMLElement;
  detail: HTMLElement;
  last: StageState | null;
}

export class Ritual {
  readonly el: HTMLElement;
  private readonly list: HTMLOListElement;
  /** One moon per stage, lit as each stage completes: the mockup's moon-phase row. */
  readonly moons: HTMLElement;
  private readonly nodes = new Map<StageKey, RiteNodes>();
  private first = true;

  constructor() {
    this.list = h('ol', { class: 'rites' });
    this.moons = h('span', { class: 'moon-row', 'aria-hidden': 'true' });
    this.el = h('div', { class: 'ritual' }, this.list);
  }

  update(job: JobSummary): void {
    job.stages.forEach((s, i) => {
      let n = this.nodes.get(s.key);
      if (n === undefined) {
        n = this.make(s.key, i);
        this.nodes.set(s.key, n);
      }
      this.apply(n, s, stageNotRun(job, s.key));
    });
    this.el.dataset.status = job.status;
    if (this.moons.childElementCount !== job.stages.length) {
      this.moons.replaceChildren(...job.stages.map((_, i) => moonImg(MOON_PHASES[i % MOON_PHASES.length])));
    }
    job.stages.forEach((s, i) => {
      const moon = this.moons.children[i];
      if (moon instanceof HTMLElement) moon.dataset.status = s.status;
    });
    this.first = false;
  }

  private make(key: StageKey, index: number): RiteNodes {
    const status = h('span', { class: 'rite-status' });
    const detail = h('p', { class: 'rite-detail' });
    const li = h(
      'li',
      { class: 'rite', 'data-status': 'pending', style: `--i:${index}` },
      h('img', {
        class: 'rite-icon',
        src: `/art/icon-${STAGE_ICONS[key]}.webp`,
        alt: '',
        width: '32',
        height: '32',
        decoding: 'async',
        'aria-hidden': 'true',
      }),
      h(
        'div',
        { class: 'rite-body' },
        h('h3', { class: 'rite-title' }, h('span', { class: 'rite-name' }, RITES[key].rite), ' ', h('code', { class: 'rite-stage' }, key)),
        h('p', { class: 'rite-what' }, RITES[key].what),
        detail,
      ),
      status,
    );
    this.list.append(li);
    return { li, status, detail, last: null };
  }

  private apply(n: RiteNodes, s: StageState, notRun: { reason: string | null } | undefined): void {
    const prev = n.last;
    n.last = s;
    n.li.dataset.status = s.status;
    // A stage the run passed over on purpose says so, with the pipeline's reason; "not reached" is for a run cut short.
    n.status.textContent = notRun === undefined ? STATUS_TEXT[s.status] : NOT_RUN_TEXT;
    const detail = notRun === undefined ? s.detail : notRunDetail(s.key, notRun.reason);
    n.detail.textContent = detail ?? '';
    n.detail.hidden = detail === null;
    if (s.status === 'running') n.li.setAttribute('aria-current', 'step');
    else n.li.removeAttribute('aria-current');
    // Announce real changes only (not the replayed history on first paint).
    if (!this.first && prev !== null && prev.status !== s.status && s.status !== 'pending' && s.status !== 'skipped') {
      const label = `${RITES[s.key].rite} (${s.key}): ${STATUS_TEXT[s.status]}`;
      announce(s.detail !== null && s.status !== 'running' ? `${label}. ${s.detail}` : label);
    }
  }
}
