// The job page renders each Outcome in its own state, in Chromium, against the dev server (Vite
// middleware, the client source as it is). The job API and its event stream are answered by the
// test, so no pipeline runs; `numbers: null` and `facts: null` cases are included. Screenshots go to
// .work/ui-states/ for review.
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JobOutcome, JobSummary, StageState } from '../../web/shared/api';
import { REPO_ROOT, startServer } from '../../web/server/main';
import type { RunningServer } from '../../web/server/main';
import { holdPipelineSlot } from '../support/holdPipelineSlot';
import { launchChromium, type LaunchedChromium } from '../support/launchChromium';
import { testServerOptions } from './helpers';
import { lowContrastTexts } from './textContrast';

const SHOTS = join(REPO_ROOT, '.work', 'ui-states');

let server: RunningServer;
let runsDir: string;
let chrome: LaunchedChromium;

// Stopping Chromium and the dev server's Vite takes more than the default 10 s when the suite is busy.

const STAGES = ['unpack', 'convert', 'translate', 'emit', 'typecheck', 'verify', 'build'] as const;
function stages(status: StageState['status'][]): StageState[] {
  return STAGES.map((key, i) => ({ key, status: status[i] ?? 'skipped', detail: null, facts: {} }));
}

const numbers = (translated: number, candidates: number, typeErrors: number): NonNullable<JobOutcome['numbers']> => ({
  candidateClasses: candidates,
  translatedClasses: translated,
  cleanClasses: translated,
  looseClasses: 0,
  untranslatedCodeClasses: 0,
  unparsedClasses: 0,
  unsupportedClasses: candidates - translated,
  omittedClasses: candidates - translated,
  typeErrors,
  droppedPlacements: 0,
  namedLimits: 0,
  stubDependentClasses: 0,
  consideredClasses: candidates,
  totalClasses: candidates,
  notConsideredClasses: 0,
});

function outcome(o: Partial<JobOutcome> & Pick<JobOutcome, 'outcome'>): JobOutcome {
  return { reasonCode: null, reason: '', numbers: null, gaps: [], facts: null, obfuscation: null, referenceId: null, runLimitS: 300, embeddedSwfs: null, ...o };
}

function job(id: string, over: Partial<JobSummary>): JobSummary {
  return {
    id,
    name: 'game.swf',
    source: 'upload',
    sample: null,
    sha256: 'ab'.repeat(32),
    status: 'succeeded',
    queuePosition: null,
    stages: stages(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok']),
    warnings: [],
    error: null,
    outcome: null,
    verifyNotes: [],
    createdAt: '2026-11-18T10:00:00.000Z',
    startedAt: '2026-11-18T10:00:00.000Z',
    finishedAt: '2026-11-18T10:00:42.000Z',
    timeoutSeconds: 300,
    results: null,
    artifacts: { app: true, report: false, project: true, sourceFiles: 0 },
    ...over,
  };
}

const id = (n: number): string => n.toString(16).padStart(24, '0');

/**
 * Answers the job, its events and its players for one job (and its fidelity report, a plain page, with 
eport);
 * everything else goes to the server.
 */
async function open(j: JobSummary, shot: string, report = false): Promise<Page> {
  const page = await chrome.browser.newPage({ viewport: { width: 1200, height: 900 } });
  if (report) {
    await page.route(`**/api/jobs/${j.id}/out/fidelity-report.html`, (r) =>
      r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="background:#fff;color:#000">fidelity report</body>' }),
    );
  }
  await page.route(`**/api/jobs/${j.id}`, (r) => r.fulfill({ json: j }));
  await page.route(`**/api/jobs/${j.id}/events`, (r) =>
    r.fulfill({ status: 200, contentType: 'text/event-stream', body: `event: reset\ndata: ${JSON.stringify({ job: j, log: [] })}\n\n` }),
  );
  await page.route(`**/api/jobs/${j.id}/app/**`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="background:#123">converted</body>' }));
  // A real sample plays in the Ruffle panel (CORS: the Ruffle frame is an opaque origin).
  const swf = await readFile(join(REPO_ROOT, 'samples', 'clickgoto', 'test.swf'));
  await page.route(`**/api/jobs/${j.id}/swf`, (r) =>
    r.fulfill({ body: swf, contentType: 'application/x-shockwave-flash', headers: { 'Access-Control-Allow-Origin': '*' } }),
  );
  await page.goto(`${server.url}/#/job/${j.id}`);
  await page.waitForSelector('.result-slot > *, .failure:not([hidden])', { timeout: 30_000 });
  // Give Ruffle a moment to draw the first frame before the screenshot.
  if ((await page.locator('.is-original').count()) > 0) await page.waitForTimeout(3000);
  await page.screenshot({ path: join(SHOTS, `${shot}.png`), fullPage: true });
  // Every text reaches WCAG AA against what is really behind it (the waking headline has settled).
  await page.waitForTimeout(1800);
  expect(await lowContrastTexts(page), `${shot}: texts below AA`).toEqual([]);
  await page.setViewportSize({ width: 1200, height: 900 });
  return page;
}

describe('result page per Outcome (Chromium)', () => {
  // Chromium in this process counts against the suite's pipeline slots, like the engine's browser tests.
  holdPipelineSlot();
  beforeAll(async () => {
    runsDir = await mkdtemp(join(tmpdir(), 'web-states-'));
    server = await startServer(testServerOptions({ dev: true }), { runsDir, log: () => undefined });
    chrome = await launchChromium();
    await mkdir(SHOTS, { recursive: true });
  }, 120_000);

  afterAll(async () => {
    await chrome?.stop();
    await server?.close();
    await rm(runsDir, { recursive: true, force: true });
  }, 60_000);

  it('converted: as before, with the download', { timeout: 120_000 }, async () => {
    const page = await open(job(id(1), { outcome: outcome({ outcome: 'converted', reason: '4 of 4 classes translated', numbers: numbers(4, 4, 0) }) }), 'converted');
    expect(await page.textContent('.alive-title')).toBe('It lives.');
    expect(await page.locator('.gap-panel').count()).toBe(0);
    expect(await page.locator('a[download]').count()).toBe(1);
    expect(await page.locator('.is-original .side-name').textContent()).toBe('Original (Flash, played by Ruffle)');
    expect(await page.locator('.is-converted .side-name').textContent()).toBe('Converted (TypeScript + PixiJS)');
    // Keyboard games need the keys: the converted player takes focus once it has loaded.
    await page.waitForFunction(() => document.activeElement?.matches('.is-converted iframe') === true, undefined, { timeout: 10_000 });
    await page.close();
  });

  it('converted-with-gaps: the gap panel with counts in plain words', { timeout: 120_000 }, async () => {
    const page = await open(
      job(id(2), {
        outcome: outcome({
          outcome: 'converted-with-gaps',
          reason: '5 of 6 classes translated (6 of 8 classes considered), 2 type errors',
          numbers: { ...numbers(5, 6, 2), totalClasses: 8, notConsideredClasses: 2 },
          gaps: [
            { kind: 'type-error', count: 2, examples: [] },
            { kind: 'untranslated-class', count: 1, examples: [] },
          ],
          obfuscation: { recovered: true, fallback: false, recoveredClasses: 5, candidateClasses: 6, unrecoverableClasses: 0 },
        }),
      }),
      'converted-with-gaps',
    );
    const panel = (await page.textContent('.gap-panel')) ?? '';
    expect(panel).toContain('5 of 6 classes translated');
    expect(panel).toContain('6 of 8 classes of the file were considered');
    expect(panel).toContain('2 type errors in the TypeScript');
    expect(panel).toContain('1 class was not translated');
    expect(panel).toContain('obfuscated: names renamed');
    expect(panel).not.toContain('will probably not run');
    expect(await page.textContent('.alive-title')).toBe('It lives, with gaps.');
    // One class count per page: the tile shows the same figure as the gap panel.
    const tile = page.locator('.tile', { hasText: 'Classes translated' });
    expect(await tile.locator('.tile-value').textContent()).toBe('5 of 6');
    expect(await tile.locator('.tile-sub').textContent()).toContain('5 clean · 0 loose · 1 unsupported · 1 omitted');
    await page.close();
  });

  it('converted-with-gaps with few classes and numbers: null', { timeout: 120_000 }, async () => {
    const few = await open(
      job(id(3), { outcome: outcome({ outcome: 'converted-with-gaps', numbers: numbers(1, 9, 0), gaps: [{ kind: 'class-omitted', count: 8, examples: [] }] }) }),
      'converted-with-gaps-few',
    );
    expect(await few.textContent('.gap-panel')).toContain('will probably not run');
    expect(await few.textContent('.alive-title')).toBe('Partly raised.');
    await few.close();
    const none = await open(job(id(4), { outcome: outcome({ outcome: 'converted-with-gaps', numbers: null, facts: null, gaps: [{ kind: 'type-error', count: 1, examples: [] }] }) }), 'converted-with-gaps-null');
    const text = (await none.textContent('.gap-panel')) ?? '';
    expect(text).toContain('1 type error in the TypeScript');
    expect(text).not.toContain('classes translated');
    expect(await none.locator('.tile', { hasText: 'Classes translated' }).locator('.tile-value').textContent()).toBe('none reported');
    await none.close();
  });

  it('converted-with-gaps for a wrapper: says the SWF inside was not converted', { timeout: 120_000 }, async () => {
    const page = await open(
      job(id(8), {
        outcome: outcome({
          outcome: 'converted-with-gaps',
          reason: 'the file is a wrapper around another SWF that was not converted (1 embedded, 7.0 MiB); 3 of 3 classes translated',
          numbers: { ...numbers(3, 3, 0), totalClasses: 5, notConsideredClasses: 2 },
          gaps: [
            { kind: 'embedded-swf', count: 1, examples: ['id 46: CWS v10, 7349081 bytes'] },
            { kind: 'classes-not-considered', count: 2, examples: [] },
          ],
          embeddedSwfs: { count: 1, totalBytes: 7349081, largestBytes: 7349081 },
        }),
      }),
      'converted-with-gaps-wrapper',
    );
    const panel = (await page.textContent('.gap-panel')) ?? '';
    expect(await page.textContent('.gap-wrapper')).toContain('This file is a wrapper around another SWF (1 embedded, 7.0 MiB)');
    expect(await page.textContent('.alive-title')).toBe('Only the wrapper rose.');
    expect(panel).toContain('1 embedded SWF inside the file was not converted');
    expect(panel).toContain('3 of 5 classes of the file were considered');
    // Said once: the classes-not-considered gap is folded into the considered line.
    expect(panel).not.toContain('classes of the file were not considered');
    await page.close();
  });

  it('converted after unwrapping: says the SWF inside the wrapper was converted, no wrapper warning', { timeout: 120_000 }, async () => {
    const page = await open(
      job(id(9), {
        outcome: outcome({
          outcome: 'converted',
          reason: 'the SWF inside the wrapper (id 46, 7.0 MiB) was converted; 3 of 3 classes translated',
          numbers: numbers(3, 3, 0),
          unwrapped: {
            wrapper: { signature: 'FWS', version: 10, sizeBytes: 7350000 },
            steps: [{ characterId: 46, signature: 'CWS', version: 10, sizeBytes: 7349081 }],
          },
        }),
      }),
      'converted-unwrapped',
    );
    expect(await page.textContent('.alive-unwrap')).toBe(
      'This file is a wrapper: the SWF inside it (id 46, 7.0 MiB) was taken out and converted instead of the wrapper, whose own timeline and code are left out. The original player plays the file as uploaded.',
    );
    expect(await page.textContent('.alive-title')).toBe('It lives.');
    expect(await page.locator('.gap-wrapper').count()).toBe(0);
    await page.close();
  });

  it('scales the converted preview to its pane and groups repeated left-out entries', { timeout: 120_000 }, async () => {
    const version = 'swf-version at line 1: SWF version 6: names are case-insensitive';
    const j = job(id(11), {
      outcome: outcome({ outcome: 'converted', reason: '3 of 3 classes translated', numbers: numbers(3, 3, 0), facts: { scriptVersion: 'as1-2' } as JobOutcome['facts'] }),
      results: {
        stage: { width: 180, height: 210 },
        overallMatch: null,
        traceScore: null,
        classCounts: null,
        classes: [],
        unsupported: [
          { kind: 'avm1-limit', message: `scripts/frame_1/DoAction.as: ${version}`, id: null, tag: 'frame_root_f1' },
          { kind: 'avm1-limit', message: `scripts/frame_2/DoAction.as: ${version}`, id: null, tag: 'frame_root_f2' },
          { kind: 'avm1-limit', message: `scripts/frame_3/DoAction.as: ${version}`, id: null, tag: 'frame_root_f3' },
          { kind: 'sound', message: 'DefineSoundTag (sound) is unsupported', id: 7, tag: null },
        ],
      },
    });
    const page = await open(j, 'converted-scaled-grouped');
    // The preview frame has the stage's own size and is scaled as a whole: it covers the pane inside the bezel,
    // as the Ruffle frame does, with the aspect kept.
    const sizes = await page.evaluate(() => {
      const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
      const f = document.querySelector<HTMLIFrameElement>('.is-converted .screen iframe')!;
      return { own: [f.style.width, f.style.height], converted: box('.is-converted .screen iframe'), pane: box('.is-converted .screen'), original: box('.is-original .screen iframe') };
    });
    expect(sizes.own).toEqual(['180px', '210px']);
    expect(sizes.converted.width).toBeGreaterThan(300);
    expect(Math.abs(sizes.converted.width - sizes.original.width)).toBeLessThan(2);
    // The pane inside the bezel is a little off the stage's aspect, so the height is letterboxed by a few pixels.
    expect(Math.abs(sizes.converted.height - sizes.original.height)).toBeLessThan(4);
    expect(sizes.converted.width).toBeLessThanOrEqual(sizes.pane.width);
    expect(sizes.converted.height).toBeLessThanOrEqual(sizes.pane.height);
    expect(Math.abs(sizes.converted.width / sizes.converted.height - 180 / 210)).toBeLessThan(0.01);
    // Four entries, two rows: the tile gives both numbers and the row opens to every place.
    const tile = page.locator('.tile:has-text("Stayed in the grave")');
    expect(await tile.locator('.tile-value').textContent()).toBe('2');
    expect(await tile.locator('.tile-sub').textContent()).toContain('different limits in the list of what was left out, found in 4 places.');
    await tile.locator('button').click();
    const rows = page.locator('table:has(caption:text-is("Unsupported features")) tbody tr');
    expect(await rows.count()).toBe(2);
    expect(await rows.nth(0).locator('summary').textContent()).toBe('3 places');
    expect(await rows.nth(0).locator('td').nth(2).textContent()).toBe(version);
    await rows.nth(0).locator('summary').click();
    expect(await rows.nth(0).locator('li').allTextContents()).toEqual([
      'frame_root_f1 · scripts/frame_1/DoAction.as',
      'frame_root_f2 · scripts/frame_2/DoAction.as',
      'frame_root_f3 · scripts/frame_3/DoAction.as',
    ]);
    expect(await rows.nth(1).locator('td').nth(1).textContent()).toBe('id 7');
    await page.screenshot({ path: join(SHOTS, 'converted-scaled-grouped-list.png') });
    await page.close();
  });

  it('converted ActionScript 1/2 with Verify: measured values, the trace not compared with its reason', { timeout: 120_000 }, async () => {
    const st = stages(['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok']);
    st[5] = { ...st[5], detail: 'overall match 100.00%, trace score not compared' };
    const j = job(id(10), {
      stages: st,
      outcome: outcome({ outcome: 'converted', reason: '3 of 3 classes translated', numbers: numbers(3, 3, 0), facts: { scriptVersion: 'as1-2' } as JobOutcome['facts'] }),
      results: {
        stage: { width: 550, height: 400 },
        overallMatch: { value: 100, reasons: [], basis: '10 of 10 sampled frames compared' },
        traceScore: { value: null, reasons: ['no-reference-trace'], basis: null },
        classCounts: null,
        classes: [{ className: 'frame_root_f1', status: 'clean', omitted: false, overridden: false, path: 'src/avm1/frame_root_f1.ts', diagnostics: 0, typeErrors: 0 }],
        unsupported: [],
      },
      artifacts: { app: true, report: true, project: true, sourceFiles: 0 },
    });
    const page = await open(j, 'converted-as12-measured', true);
    expect(await page.textContent('.alive-title')).toBe('It lives.');
    expect(await page.getAttribute('.gauge:has-text("Overall match")', 'aria-label')).toBe('Overall match: 100.00%');
    const trace = (await page.textContent('.gauge:has-text("Trace score")')) ?? '';
    expect(trace).toContain('not compared');
    expect(trace).toContain('No reference trace was recorded for this SWF');
    expect(await page.textContent('.tile:has-text("Scripts translated") .tile-value')).toBe('3 of 3');
    expect(await page.textContent('.rite:has(code:text-is("verify")) .rite-status')).toBe('done');
    expect(await page.textContent('.rite:has(code:text-is("verify")) .rite-detail')).toBe('overall match 100.00%, trace score not compared');
    expect(await page.locator('.report-frame').count()).toBe(1);
    await page.close();
  });

  it('converted with Verify not run: says "not run" in the ritual, the gauges and the autopsy, and no "It lives"', { timeout: 120_000 }, async () => {
    const j = job(id(11), {
      stages: stages(['ok', 'ok', 'ok', 'ok', 'ok', 'skipped', 'ok']),
      warnings: [{ stage: 'verify', message: '--verify is not run for an ActionScript 1/2 file yet' }],
      outcome: outcome({ outcome: 'converted', reason: '3 of 3 classes translated', numbers: numbers(3, 3, 0), facts: { scriptVersion: 'as1-2' } as JobOutcome['facts'] }),
      results: { stage: null, overallMatch: null, traceScore: null, classCounts: null, classes: [], unsupported: [] },
    });
    const page = await open(j, 'converted-verify-not-run');
    expect(await page.textContent('.alive-title')).toBe('Raised, not measured.');
    expect(await page.textContent('.alive-sub')).toContain('It was not compared with the original');
    expect(await page.getAttribute('.alive-title', 'class')).toContain('is-partial');
    const rite = page.locator('.rite:has(code:text-is("verify"))');
    expect(await rite.locator('.rite-status').textContent()).toBe('not run');
    expect(await rite.locator('.rite-detail').textContent()).toBe(
      'This run was not compared with the original, so there is no match score. The pipeline said: --verify is not run for an ActionScript 1/2 file yet',
    );
    expect(await page.locator('.rite-status:text-is("not reached")').count()).toBe(0);
    for (const g of ['Overall match', 'Trace score']) {
      const gauge = page.locator(`.gauge:has-text("${g}")`);
      expect(await gauge.getAttribute('aria-label')).toBe(`${g}: not run`);
      expect(await gauge.textContent()).toContain('Not measured: the verify stage was not run for this file.');
    }
    expect(await page.textContent('#' + (await page.getAttribute('[role="tabpanel"]:not([hidden])', 'id')))).toBe(
      'No autopsy was performed: the verify stage was not run for this file, so it was not compared with the original. The pipeline said: --verify is not run for an ActionScript 1/2 file yet',
    );
    await page.close();
  });

  it('refused: the reason large, what to try, no download and no converted player', { timeout: 120_000 }, async () => {
    const page = await open(
      job(id(5), {
        status: 'refused',
        stages: stages(['skipped']),
        artifacts: { app: false, report: false, project: false, sourceFiles: 0 },
        outcome: outcome({ outcome: 'refused', reasonCode: 'actionscript-1-2', reason: 'the file holds ActionScript 3 code but its header does not mark it as an ActionScript 3 movie, which is not supported', numbers: null, facts: null }),
      }),
      'refused',
    );
    expect(await page.textContent('.outcome-reason')).toBe('the file holds ActionScript 3 code but its header does not mark it as an ActionScript 3 movie, which is not supported');
    expect(await page.locator('.job-head.is-compact').count()).toBe(1);
    expect(await page.textContent('.outcome-hint')).toContain('its header does not mark it as an ActionScript 3 movie');
    expect(await page.locator('a[download]').count()).toBe(0);
    expect(await page.locator('iframe[src*="/app/"]').count()).toBe(0);
    // The Ruffle panel is the only player, and says it is the original.
    expect(await page.locator('.is-original .side-name').textContent()).toBe('Original (Flash, played by Ruffle)');
    expect(await page.locator('iframe[src*="ruffle-frame.html"]').count()).toBe(1);
    expect(await page.locator('.is-converted').count()).toBe(0);
    await page.close();
  });

  it('refused not-swf: no player at all', { timeout: 120_000 }, async () => {
    const page = await open(
      job(id(7), {
        status: 'refused',
        stages: stages(['refused']),
        artifacts: { app: false, report: false, project: false, sourceFiles: 0 },
        outcome: outcome({ outcome: 'refused', reasonCode: 'not-swf', reason: 'the file is not a SWF', numbers: null, facts: null }),
      }),
      'refused-not-swf',
    );
    expect(await page.textContent('.outcome-hint')).toContain('.swf');
    // The refused stage is neutral: no red "failed" anywhere in the ritual.
    expect(await page.locator('.rite[data-status="refused"] .rite-status').textContent()).toBe('refused here');
    expect(await page.locator('.rite[data-status="failed"]').count()).toBe(0);
    expect(await page.locator('iframe').count()).toBe(0);
    await page.close();
  });

  it('failed: our side, the reference id, no stack trace', { timeout: 120_000 }, async () => {
    const page = await open(
      job(id(6), {
        status: 'failed',
        stages: stages(['ok', 'ok', 'failed']),
        error: { stage: 'translate', reportedStage: 'pipeline', message: 'an internal error stopped the run (reference 3fa9c01e)' },
        artifacts: { app: false, report: false, project: false, sourceFiles: 0 },
        outcome: outcome({ outcome: 'failed', reasonCode: 'internal-error', reason: 'an internal error stopped the run (reference 3fa9c01e)', referenceId: '3fa9c01e', numbers: null, facts: null }),
      }),
      'failed',
    );
    const text = (await page.textContent('.failure')) ?? '';
    expect(text).toContain('Something went wrong on our side');
    expect(text).toContain('3fa9c01e');
    expect(await page.locator('.failure pre').count()).toBe(0);
    // The job title steps back to one line above the panel, as on the refused page.
    expect(await page.locator('.job-head.is-compact').count()).toBe(1);
    expect(await page.locator('.failure .is-original .side-name').textContent()).toBe('Original (Flash, played by Ruffle)');
    expect(await page.locator('a[download]').count()).toBe(0);
    await page.close();
  });

  it('a silent event stream: the page still shows the end without a reload', { timeout: 120_000 }, async () => {
    const running = job(id(9), { status: 'running', stages: stages(['running', 'pending', 'pending', 'pending', 'pending', 'pending', 'pending']), finishedAt: null });
    const refused = job(id(9), {
      status: 'refused',
      stages: stages(['refused']),
      outcome: outcome({ outcome: 'refused', reasonCode: 'not-swf', reason: 'the file is not a SWF', numbers: null, facts: null }),
    });
    const page = await chrome.browser.newPage({ viewport: { width: 1200, height: 900 } });
    // The job is running when the page asks first and has ended on every later request.
    let asked = 0;
    await page.route(`**/api/jobs/${running.id}`, (r) => {
      asked += 1;
      return r.fulfill({ json: asked === 1 ? running : refused });
    });
    // The stream opens and then says nothing at all: no history, no change, no error.
    await page.route(`**/api/jobs/${running.id}/events`, () => undefined);
    await page.goto(`${server.url}/#/job/${running.id}`);
    await page.waitForSelector('.rite[data-status="running"]', { timeout: 30_000 });
    expect(await page.locator('.result-slot > *').count()).toBe(0);
    await page.waitForSelector('.result-slot > *', { timeout: 20_000 });
    expect(await page.locator('.rite[data-status="refused"] .rite-status').textContent()).toBe('refused here');
    expect(asked).toBeGreaterThanOrEqual(2);
    await page.close();
  });
});
