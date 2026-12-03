// The two players of a job page. The original SWF runs in Ruffle; the converted project runs as
// built by this server. Their labels must never be confusable: the Ruffle panel is not our output.
import type { JobSummary } from '../../shared/api';
import { jobUrl } from './api';
import { h } from './dom';
import { fitStage } from './outcomeText';

export const ORIGINAL_LABEL = 'Original (Flash, played by Ruffle)';
export const CONVERTED_LABEL = 'Converted (TypeScript + PixiJS)';

function frame(src: string, title: string): HTMLIFrameElement {
  return h('iframe', { src, title, sandbox: 'allow-scripts', referrerpolicy: 'no-referrer', loading: 'lazy' });
}

/** The dark bezel between the pane's border and the player, in CSS pixels (styles/ornate.css, `.screen iframe`). */
const BEZEL = 6;

export interface StageSize {
  width: number;
  height: number;
}

interface Player {
  figure: HTMLElement;
  restart(): void;
}

/** The uploaded file as it was, emulated by Ruffle. */
export function originalPlayer(job: JobSummary, aspect: string): Player {
  const make = (): HTMLIFrameElement => frame(jobUrl.ruffle(job.id), `${ORIGINAL_LABEL}: ${job.name}`);
  const box = h('div', { class: 'screen', style: `aspect-ratio: ${aspect}` }, make());
  const figure = h(
    'figure',
    { class: 'side is-original' },
    h(
      'figcaption',
      {},
      h('span', { class: 'side-badge' }, 'Original'),
      h('span', { class: 'side-name' }, ORIGINAL_LABEL),
      h('span', { class: 'side-sub' }, 'the uploaded file as it was, not the conversion'),
    ),
    box,
  );
  return { figure, restart: () => box.replaceChildren(make()) };
}

/** The converted project, built for the preview. Focused when it loads, so keyboard games get the keys. */
export function convertedPlayer(job: JobSummary, aspect: string, buildDetail: string | null, stage: StageSize | null = null): Player {
  let current: HTMLIFrameElement | null = null;
  const make = (): HTMLIFrameElement => {
    const f = frame(jobUrl.app(job.id), `${CONVERTED_LABEL}: ${job.name}`);
    f.addEventListener('load', () => f.focus({ preventScroll: true }));
    current = f;
    return f;
  };
  // The converted page draws its canvas at the stage's own size and never larger, so in a pane wider than the stage
  // it sat small in the middle while Ruffle filled its pane. The frame is given the stage's size and scaled as a
  // whole to fit the pane: aspect kept, nothing cut. The frame is sandboxed, so its page cannot be styled from here.
  const fit = (): void => {
    if (current === null || stage === null) return;
    const { scale, left, top } = fitStage({ width: box.clientWidth - 2 * BEZEL, height: box.clientHeight - 2 * BEZEL }, stage);
    if (scale === 0) return;
    Object.assign(current.style, {
      inset: 'auto',
      left: `${BEZEL + left}px`,
      top: `${BEZEL + top}px`,
      width: `${stage.width}px`,
      height: `${stage.height}px`,
      transformOrigin: '0 0',
      transform: `scale(${scale})`,
    });
  };
  const box: HTMLElement = h(
    'div',
    { class: 'screen', style: `aspect-ratio: ${aspect}` },
    job.artifacts.app
      ? make()
      : h(
          'p',
          { class: 'screen-empty' },
          'The converted project could not be built for the preview',
          buildDetail ? `: ${buildDetail}` : '.',
          ' The project zip is still complete.',
        ),
  );
  const figure = h(
    'figure',
    { class: 'side is-converted' },
    h(
      'figcaption',
      {},
      h('span', { class: 'side-badge' }, 'Converted'),
      h('span', { class: 'side-name' }, CONVERTED_LABEL),
      h('span', { class: 'side-sub' }, 'what this tool made of it'),
    ),
    box,
  );
  // The observer also reports the first size, once the pane is laid out.
  fit();
  if (stage !== null && typeof ResizeObserver !== 'undefined') new ResizeObserver(fit).observe(box);
  return {
    figure,
    restart: () => {
      if (!job.artifacts.app) return;
      box.replaceChildren(make());
      fit();
    },
  };
}

const SANDBOX_NOTE = 'Runs sandboxed: no access to this page, your cookies or other sites. Browsers keep sound off until you click a frame.';

/** Both players side by side, for a run that produced a project. */
export function playerPair(job: JobSummary, aspect: string, stage: StageSize | null = null): HTMLElement {
  const build = job.stages.find((s) => s.key === 'build');
  const original = originalPlayer(job, aspect);
  const converted = convertedPlayer(job, aspect, build?.detail ?? null, stage);
  return h(
    'section',
    { class: 'seance', 'aria-labelledby': 'seance-title' },
    h(
      'div',
      { class: 'seance-head' },
      h('h3', { id: 'seance-title' }, 'Original and converted, side by side'),
      h(
        'div',
        { class: 'actions' },
        h('button', { type: 'button', class: 'btn btn-small', onclick: () => (original.restart(), converted.restart()) }, 'Restart both'),
        job.artifacts.app
          ? h('a', { class: 'btn btn-small', href: jobUrl.app(job.id), target: '_blank', rel: 'noopener noreferrer' }, 'Open the converted game in a new tab')
          : null,
      ),
    ),
    h('div', { class: 'pair' }, original.figure, converted.figure),
    h('p', { class: 'muted small' }, SANDBOX_NOTE),
  );
}

/** Only the original, for a refused or failed run: there is no converted project to show. */
export function originalOnly(job: JobSummary, aspect: string): HTMLElement {
  const original = originalPlayer(job, aspect);
  return h(
    'section',
    { class: 'seance is-single', 'aria-label': ORIGINAL_LABEL },
    h('div', { class: 'single' }, original.figure),
    h('p', { class: 'muted small' }, 'No converted version exists for this file. ', SANDBOX_NOTE),
  );
}
