// The loading panel of the emitted page (real-games Requirement 26, design D43): the logic that moves it. The panel
// itself is markup in index.html, painted before any script runs. Progress comes only from items that have been
// loaded; nothing here reads a clock.
import type { SceneJson } from './scene';

/** The steps the panel names, in the order the page goes through them. */
export type LoadStep = 'code' | 'scene' | 'shapes' | 'images' | 'data' | 'starting';

export const STEP_TEXT: Readonly<Record<LoadStep, string>> = {
  code: 'Loading the game code',
  scene: 'Loading the scene',
  shapes: 'Loading shapes',
  images: 'Loading images',
  data: 'Loading embedded data',
  starting: 'Starting the game',
};

export const PANEL_ID = 'swf-resurrect-loading';

/** The members of the panel's elements that are used; a test gives plain objects. */
export interface PanelElements {
  root: { remove(): void; setAttribute(name: string, value: string): void };
  step: { textContent: string | null };
  bar: { style: { width: string } };
  count: { textContent: string | null };
  error: { textContent: string | null; hidden: boolean };
}

/** The panel's elements in a document, or null when the page has no panel (an older index.html, `?timelineOnly`). */
export function findPanel(doc: { getElementById(id: string): unknown }): PanelElements | null {
  const get = (id: string): unknown => doc.getElementById(id);
  const root = get(PANEL_ID);
  const step = get(`${PANEL_ID}-step`);
  const bar = get(`${PANEL_ID}-bar`);
  const count = get(`${PANEL_ID}-count`);
  const error = get(`${PANEL_ID}-error`);
  if (root === null || step === null || bar === null || count === null || error === null) return null;
  if (root === undefined || step === undefined || bar === undefined || count === undefined || error === undefined) return null;
  return { root, step, bar, count, error } as PanelElements;
}

/**
 * The items the page loads before the game starts: the scene, each shape and each placed bitmap of the scene, and
 * each embedded bitmap and embedded binary of the project's classes.
 */
export function countLoadItems(scene: SceneJson, embeddedBitmaps: number, embeddedBinaries: number): number {
  let n = 1;
  for (const sym of Object.values(scene.symbols)) if (sym.type === 'shape' || sym.type === 'bitmap') n++;
  return n + embeddedBitmaps + embeddedBinaries;
}

/** What to say when loading fails: the file when one is known, then the error. */
export function failureText(file: string | null, error: string): string {
  return file === null || file === '' ? `Loading failed: ${error}` : `Loading failed at ${file}: ${error}`;
}

export class LoadingPanel {
  private doneCount = 0;
  private totalCount = 0;
  private current: LoadStep = 'code';
  private state: 'loading' | 'failed' | 'removed' = 'loading';

  /** `els` null: the page has no panel; every call is then a no-op on the page and the counts are still kept. */
  constructor(private readonly els: PanelElements | null) {}

  get done(): number {
    return this.doneCount;
  }

  get total(): number {
    return this.totalCount;
  }

  get step(): LoadStep {
    return this.current;
  }

  get failed(): boolean {
    return this.state === 'failed';
  }

  get removed(): boolean {
    return this.state === 'removed';
  }

  /** The number of items known; called once the scene says how many there are. */
  setTotal(total: number): void {
    this.totalCount = Math.max(0, Math.floor(total));
    this.draw();
  }

  setStep(step: LoadStep): void {
    this.current = step;
    this.draw();
  }

  /** One more item has been loaded. Never goes past the total. */
  loaded(): void {
    if (this.doneCount < this.totalCount) this.doneCount++;
    this.draw();
  }

  /** Loading has failed: the panel stays and says what failed. Later progress does not change it. */
  fail(file: string | null, error: string): void {
    if (this.state !== 'loading') return;
    this.state = 'failed';
    if (this.els === null) return;
    this.els.root.setAttribute('data-state', 'failed');
    this.els.step.textContent = 'The game could not be loaded';
    this.els.error.textContent = failureText(file, error);
    this.els.error.hidden = false;
  }

  /** The Player has drawn its first frame: the panel leaves the page. A failed panel stays. */
  remove(): void {
    if (this.state !== 'loading') return;
    this.state = 'removed';
    this.els?.root.remove();
  }

  /** Bar width as a percentage of the items known; 0 while none is known. */
  get percent(): number {
    return this.totalCount === 0 ? 0 : Math.round((100 * this.doneCount) / this.totalCount);
  }

  private draw(): void {
    if (this.els === null || this.state !== 'loading') return;
    this.els.step.textContent = STEP_TEXT[this.current];
    this.els.bar.style.width = `${this.percent}%`;
    this.els.count.textContent = this.totalCount === 0 ? '' : `${this.doneCount} of ${this.totalCount} files`;
  }
}
