// Worker of typeCheckParallel.ts: checks one chunk of AVM1 units in a program of its own and posts the result.
import { parentPort, workerData } from 'node:worker_threads';
import { checkProgram } from './typeCheckGate';

const data = workerData as { files: Array<[string, string]>; repoRoot: string; chunk: string[] };
const chunk = new Set(data.chunk);
const result = checkProgram(
  { files: new Map(data.files), repoRoot: data.repoRoot },
  { roots: (rel) => chunk.has(rel), report: (rel) => chunk.has(rel), global: false },
);
parentPort?.postMessage(result);
