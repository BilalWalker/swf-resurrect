/**
 * Kills a child process together with its descendants, and keeps a registry of children so a limit can end them all.
 *
 * Windows: `taskkill /PID <pid> /T /F`, no shell. POSIX: `process.kill(-pid, 'SIGKILL')` for a detached child (it
 * leads its own process group); else the descendants are looked up in the process table (`/proc` on Linux, `ps`
 * elsewhere) and each gets SIGKILL after the child itself. A blocked synchronous stage cannot be interrupted from
 * inside the process (robustness Open_Item O1); this only ends children.
 */
import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';

/**
 * One `[pid, parent pid]` pair per running process. Empty when the table cannot be read.
 * Synchronous on purpose: a caller that does not wait for killTree (a timeout or signal handler that exits right
 * after) still has the kill done before killTree first yields.
 */
function processTable(): Array<[number, number]> {
  if (process.platform === 'linux') {
    // /proc needs no extra program (slim container images ship without `ps`). In /proc/<pid>/stat the parent pid is
    // the second field after the command name, and the name is in parentheses and may itself hold spaces or ')'.
    try {
      const rows: Array<[number, number]> = [];
      for (const n of readdirSync('/proc')) {
        if (!/^\d+$/.test(n)) continue;
        try {
          const stat = readFileSync(`/proc/${n}/stat`, 'utf8');
          const ppid = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]);
          if (Number.isInteger(ppid)) rows.push([Number(n), ppid]);
        } catch {
          /* ended between the listing and the read */
        }
      }
      return rows;
    } catch {
      /* no /proc: fall through to ps */
    }
  }
  const ps = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 });
  const rows: Array<[number, number]> = [];
  for (const line of (ps.stdout ?? '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(line);
    if (m !== null) rows.push([Number(m[1]), Number(m[2])]);
  }
  return rows;
}

/** Every descendant of `pid` in the given table, nearest first. `pid` itself is not included. */
export function descendantsOf(pid: number, table: ReadonlyArray<readonly [number, number]>): number[] {
  const children = new Map<number, number[]>();
  for (const [p, parent] of table) {
    const list = children.get(parent);
    if (list === undefined) children.set(parent, [p]);
    else list.push(p);
  }
  const found: number[] = [];
  const seen = new Set<number>([pid]);
  for (let queue = [pid]; queue.length > 0; ) {
    const next: number[] = [];
    for (const q of queue) {
      for (const c of children.get(q) ?? []) {
        if (seen.has(c)) continue;
        seen.add(c);
        found.push(c);
        next.push(c);
      }
    }
    queue = next;
  }
  return found;
}

/** The part of a ChildProcess this module uses. */
export interface KillableChild {
  readonly pid?: number | undefined;
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  kill(signal?: NodeJS.Signals | number): boolean;
}

export interface KillTreeOptions {
  /** True when the child was spawned with `detached: true` (POSIX: it leads a process group). */
  readonly detached?: boolean;
}

/** Kills `pid` and its descendants. Never throws. `child` is the fallback when the tree kill is not possible. */
export async function killTree(
  pid: number,
  child?: Pick<KillableChild, 'kill'>,
  options: KillTreeOptions = {},
): Promise<void> {
  const fallback = (): void => {
    try {
      child?.kill('SIGKILL');
    } catch {
      /* already gone */
    }
  };
  if (!Number.isInteger(pid) || pid <= 0) {
    fallback();
    return;
  }
  if (process.platform === 'win32') {
    // No shell: the pid is passed as one argument and was checked to be an integer above.
    await new Promise<void>((resolve) => {
      const k = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      k.once('error', () => resolve());
      k.once('close', () => resolve());
    });
    fallback();
    return;
  }
  if (options.detached === true) {
    try {
      process.kill(-pid, 'SIGKILL');
      return;
    } catch {
      /* no such group */
    }
  }
  // Not a group leader: its descendants are read before it dies (afterwards they belong to pid 1 and can no longer
  // be told apart), it is killed first so that it starts no further child, then each descendant is killed.
  const descendants = descendantsOf(pid, processTable());
  if (child !== undefined) fallback();
  else {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
  for (const d of descendants) {
    try {
      process.kill(d, 'SIGKILL');
    } catch {
      /* already gone */
    }
  }
}

interface Tracked {
  readonly child: KillableChild;
  readonly detached: boolean;
}

const tracked = new Set<Tracked>();

function isLive(child: KillableChild): boolean {
  return child.pid !== undefined && child.exitCode === null && child.signalCode === null;
}

/** Registers a child. Returns a function that removes it again. */
export function track(child: KillableChild & { once?: (e: 'exit', l: () => void) => unknown }, options: KillTreeOptions = {}): () => void {
  const entry: Tracked = { child, detached: options.detached === true };
  tracked.add(entry);
  child.once?.('exit', () => tracked.delete(entry));
  return () => {
    tracked.delete(entry);
  };
}

/** Kills the tree of every tracked child that is still running, then empties the registry. Never throws. */
export async function killAll(): Promise<void> {
  const entries = [...tracked];
  tracked.clear();
  await Promise.all(
    entries
      .filter((e) => isLive(e.child))
      .map((e) => killTree(e.child.pid as number, e.child, { detached: e.detached })),
  );
}

/** Number of tracked children that are still live. For tests. */
export function liveCount(): number {
  let n = 0;
  for (const e of tracked) if (isLive(e.child)) n++;
  return n;
}
