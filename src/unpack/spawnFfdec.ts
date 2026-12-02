import { spawn } from 'node:child_process';
import { killTree, track } from '../pipeline/processTree';
import { stripAnsi } from './ansi';
import { FfdecExitError, FfdecTimeoutError, JavaNotFoundError } from './errors';

export interface SpawnRequest {
  javaCommand: string;
  jarPath: string;
  args: string[];
  timeoutMs: number;
  /** When it aborts, the child tree is killed and the call rejects with the signal's reason. */
  signal?: AbortSignal;
}

export interface SpawnOutput {
  stdout: string;
  stderr: string;
}

/**
 * JVM options of every FFDec run. FFDec decompiles nested code recursively; a deeply nested ActionScript 1/2
 * function overflowed the default thread stack (java.lang.StackOverflowError), and whether it did depended on the
 * run, so the same file was sometimes refused as damaged. 64 MiB is reserved address space per thread, committed only
 * as it is used; with it the file that showed this decompiles with no overflow.
 */
export const FFDEC_JVM_OPTIONS: readonly string[] = ['-Xss64m'];

/** Runs one FFDec invocation. Injectable so error paths can be tested without Java. */
export type FfdecSpawner = (req: SpawnRequest) => Promise<SpawnOutput>;

/**
 * Spawns `java -Xss64m -jar <jar> ...args` (FFDEC_JVM_OPTIONS) without a shell. Output is ANSI-stripped.
 * @throws JavaNotFoundError on ENOENT, FfdecTimeoutError after timeoutMs (child is killed),
 *         FfdecExitError on a non-zero exit code.
 */
export const spawnFfdec: FfdecSpawner = (req) =>
  new Promise<SpawnOutput>((resolve, reject) => {
    const child = spawn(req.javaCommand, [...FFDEC_JVM_OPTIONS, '-jar', req.jarPath, ...req.args], { shell: false });
    track(child);
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;

    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      req.signal?.removeEventListener('abort', onAbort);
      fn();
    };

    const onAbort = (): void => {
      if (child.pid !== undefined) void killTree(child.pid, child);
      else child.kill();
      finish(() => reject(req.signal?.reason ?? new Error('FFDec call aborted')));
    };


    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) void killTree(child.pid, child);
      else child.kill();
      finish(() => reject(new FfdecTimeoutError(Math.round(req.timeoutMs / 1000))));
    }, req.timeoutMs);

    if (req.signal?.aborted) onAbort();
    else req.signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (d: string) => {
      stdout += d;
    });
    child.stderr?.on('data', (d: string) => {
      stderr += d;
    });

    child.on('error', (err: NodeJS.ErrnoException) => {
      finish(() => reject(err.code === 'ENOENT' ? new JavaNotFoundError() : err));
    });

    child.on('close', (code) => {
      if (timedOut) return;
      finish(() => {
        const out = { stdout: stripAnsi(stdout), stderr: stripAnsi(stderr) };
        if (code !== 0) reject(new FfdecExitError(code ?? -1, out.stderr));
        else resolve(out);
      });
    });
  });
