import { spawn } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { descendantsOf, killAll, killTree, liveCount, track, type KillableChild } from '../../src/pipeline/processTree';

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function gone(pid: number): Promise<boolean> {
  for (let i = 0; i < 50; i++) {
    if (!alive(pid)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

/** A child that is already over; 999999 is a pid that no test ever signals because the child is not live. */
function deadChild(): KillableChild & { kill: ReturnType<typeof vi.fn> } {
  return { pid: 999999, exitCode: 0, signalCode: null, kill: vi.fn(() => true) };
}

describe('processTree registry', () => {
  it('counts only live children and untracks on request', () => {
    const dead = deadChild();
    const untrack = track(dead);
    expect(liveCount()).toBe(0);
    const live: KillableChild = { pid: 999998, exitCode: null, signalCode: null, kill: () => true };
    const untrackLive = track(live);
    expect(liveCount()).toBe(1);
    untrackLive();
    untrack();
    expect(liveCount()).toBe(0);
  });

  it('killAll kills a live child and never touches a finished one', async () => {
    const dead = deadChild();
    track(dead);
    const live = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
    track(live);
    const pid = live.pid as number;
    expect(alive(pid)).toBe(true);
    await killAll();
    expect(await gone(pid)).toBe(true);
    expect(dead.kill).not.toHaveBeenCalled();
    expect(liveCount()).toBe(0);
  });

  it('killTree never throws for an invalid or unknown pid', async () => {
    const child = { kill: vi.fn(() => true) };
    await expect(killTree(-1, child)).resolves.toBeUndefined();
    expect(child.kill).toHaveBeenCalledWith('SIGKILL');
    await expect(killTree(999997)).resolves.toBeUndefined();
  });
});

describe('descendantsOf', () => {
  it('lists children, grandchildren and deeper, nearest first, and nothing outside the tree', () => {
    const table: Array<[number, number]> = [
      [1, 0],
      [10, 1],
      [11, 10],
      [12, 10],
      [13, 11],
      [14, 13],
      [20, 1],
      [21, 20],
    ];
    expect(descendantsOf(10, table)).toEqual([11, 12, 13, 14]);
    expect(descendantsOf(14, table)).toEqual([]);
    expect(descendantsOf(999, table)).toEqual([]);
  });

  it('ends on a table with a cycle', () => {
    expect(descendantsOf(5, [[5, 6], [6, 5]])).toEqual([6]);
  });
});

// POSIX only: on Windows the tree is ended by taskkill /T, which test/e2e/killTree.e2e.test.ts covers.
describe.skipIf(process.platform === 'win32')('killTree on a child that leads no process group', () => {
  it('kills the grandchild too', async () => {
    const script =
      "const g = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });" +
      "process.stdout.write(String(g.pid) + '\\n'); setTimeout(() => {}, 60000);";
    const child = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'ignore'] });
    const grandchild = await new Promise<number>((resolve) => {
      child.stdout.once('data', (d: Buffer) => resolve(Number(String(d).trim())));
    });
    try {
      expect(Number.isInteger(grandchild) && grandchild > 0).toBe(true);
      expect(alive(grandchild)).toBe(true);
      await killTree(child.pid as number, child);
      expect(await gone(child.pid as number)).toBe(true);
      expect(await gone(grandchild)).toBe(true);
    } finally {
      for (const pid of [child.pid as number, grandchild]) {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          /* gone */
        }
      }
    }
  });
});
