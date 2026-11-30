// Real result pages, on request: one real job per Outcome through the server (real pipeline, real
// preview build, no faked API), opened in Chromium and saved to .work/ui-states/real/. Run with
// SWF_RESURRECT_UI_SHOTS=1; needs Java and the FFDec jar. The default suite skips it: it takes about
// a minute and its output is screenshots for review.
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JobSummary } from '../../web/shared/api';
import { REPO_ROOT, startServer } from '../../web/server/main';
import type { RunningServer } from '../../web/server/main';
import { TAG, abcTag, buildSwf } from '../support/hostileSwf';
import { holdPipelineSlot } from '../support/holdPipelineSlot';
import { launchChromium, type LaunchedChromium } from '../support/launchChromium';
import { testServerOptions } from './helpers';

const requested = process.env.SWF_RESURRECT_UI_SHOTS === '1';
const SHOTS = join(REPO_ROOT, '.work', 'ui-states', 'real');

let server: RunningServer;
let chrome: LaunchedChromium;
let runsDir: string;

async function settle(created: Promise<{ id: string }>): Promise<JobSummary> {
  const { id } = await created;
  const j = await server.jobs.whenSettled(id);
  if (j === undefined) throw new Error('job vanished');
  return j;
}

/** Saves the page at desktop width (<name>.png) and at phone width (<name>-375.png). */
async function shoot(j: JobSummary, name: string): Promise<string> {
  const text = await shootAt(`${server.url}/#/job/${j.id}`, name, 1200);
  await shootAt(`${server.url}/#/job/${j.id}`, `${name}-375`, 375);
  return text;
}

async function shootAt(url: string, name: string, width: number): Promise<string> {
  const page = await chrome.browser.newPage({ viewport: { width, height: 900 } });
  try {
    await page.goto(url);
    await page.waitForSelector('.result-slot > *, .failure:not([hidden]), .stones', { state: 'attached', timeout: 30_000 });
    // The fidelity report is the main proof: wait until its frame has text and every image loaded.
    if ((await page.locator('.report-frame').count()) > 0) {
      await page.locator('.report-frame').scrollIntoViewIfNeeded();
      const report = await (await page.locator('.report-frame').elementHandle())?.contentFrame();
      if (!report) throw new Error('no fidelity report frame');
      await report.waitForFunction(
        () => document.body !== null && document.body.innerText.includes('Overall match') && [...document.images].every((i) => i.complete && i.naturalWidth > 0),
        undefined,
        { timeout: 30_000 },
      );
    }
    // Headless Chromium paints a sandboxed frame below the first viewport white in a fullPage capture
    // (measured: 100 % white pixels, while the frame held the report). So the viewport is made as tall
    // as the page and the page is captured as it is.
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    await page.setViewportSize({ width, height });
    await page.evaluate(() => window.scrollTo(0, 0));
    // Ruffle and the converted build draw a few frames first.
    await page.waitForTimeout(4000);
    await page.screenshot({ path: join(SHOTS, `${name}.png`) });
    return (await page.textContent('main')) ?? '';
  } finally {
    await page.close();
  }
}

describe.skipIf(!requested)('real result pages', () => {
  // Chromium in this process counts against the suite's pipeline slots, like the engine's browser tests.
  holdPipelineSlot();
  beforeAll(async () => {
    if (!requested) return;
    runsDir = await mkdtemp(join(tmpdir(), 'web-real-'));
    server = await startServer(testServerOptions({ dev: true }), { runsDir, log: () => undefined });
    chrome = await launchChromium();
    await mkdir(SHOTS, { recursive: true });
  }, 120_000);

  afterAll(async () => {
    await chrome?.stop();
    await server?.close();
    if (runsDir !== undefined) await rm(runsDir, { recursive: true, force: true });
  }, 60_000);

  it('landing and gallery', { timeout: 120_000 }, async () => {
    expect(await shootAt(`${server.url}/`, 'landing', 1200)).toContain('How It Works');
    await shootAt(`${server.url}/`, 'landing-375', 375);
  });

  it('converted: gradients', { timeout: 240_000 }, async () => {
    const j = await settle(server.jobs.submitSample('gradients', true));
    expect(j.outcome?.outcome).toBe('converted');
    expect(await shoot(j, 'converted')).toContain('It lives.');
  });

  it('converted-with-gaps: slider_component', { timeout: 240_000 }, async () => {
    const j = await settle(server.jobs.submitSample('slider_component', true));
    expect(j.outcome?.outcome).toBe('converted-with-gaps');
    const text = await shoot(j, 'converted-with-gaps');
    expect(text).toContain('Converted with gaps');
  });

  // An ActionScript 1/2 file is converted now (the AVM1 path); a file with ActionScript 3 code and no ActionScript 3
  // flag in its header is still refused `actionscript-1-2` (measured with this file and real FFDec).
  it('refused: a generated file with ActionScript 3 code but no ActionScript 3 header flag', { timeout: 120_000 }, async () => {
    const abc = [0x10, 0x00, 0x2e, 0x00, ...new Array<number>(20).fill(0)];
    const j = await settle(server.jobs.submitUpload(Buffer.from(buildSwf({ version: 9, tags: [abcTag(TAG.DoABC, abc)] })), 'mixed.swf', true));
    expect(j.status).toBe('refused');
    expect(j.stages.some((s) => s.status === 'failed')).toBe(false);
    expect(j.stages.some((s) => s.status === 'refused')).toBe(true);
    expect(await shoot(j, 'refused')).toContain('its header does not mark it as an ActionScript 3 movie');
  });

  it('failed: Java gone after start-up', { timeout: 120_000 }, async () => {
    const saved = process.env.PATH;
    process.env.PATH = resolve(runsDir, 'no-such-dir');
    let j: JobSummary;
    try {
      j = await settle(server.jobs.submitSample('tweendemo', true));
    } finally {
      process.env.PATH = saved;
    }
    expect(j.status).toBe('failed');
    expect(await shoot(j, 'failed')).toContain('Something went wrong on our side');
  });
});
