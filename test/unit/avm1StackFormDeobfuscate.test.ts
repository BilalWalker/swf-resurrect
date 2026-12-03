import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { parseEventScript } from '../../src/avm1/translate/parse';
import type { FfdecSpawner } from '../../src/unpack/spawnFfdec';
import { hasStackForms, hasUnpoppedValues, unpack } from '../../src/unpack/unpack';

// An obfuscated AS1/2 file (fancy-pants-world1) decompiles with stack forms FFDec cannot turn into code: a junk
// prelude, `§§push(…)`, `if(§§pop())`, `§§constant(2)`. FFDec's deobfuscation gives plain code for them, but it also
// rewrites clean AS1/2 code, so it is used only for the scripts that need it.

const root = resolve(__dirname, '..', '..');
const dirs: string[] = [];
afterAll(async () => {
  for (const d of dirs) await rm(d, { recursive: true, force: true });
});

const OBFUSCATED = 'onClipEvent(load){\n   §§push(67305985);\n   if(§§pop())\n   {\n      gotoAndStop(eval(§§constant(2))[§§constant(3)] + 1);\n   }\n}\n';
const DEOBFUSCATED = 'onClipEvent(load){\n   var §\\x10!2§ = 3180;\n   gotoAndStop(_parent.ID + 1);\n}\n';
const CLEAN = 'n = n + 1;\n';
// gunblood sprite 840 frame 85: the bytecode is _root.gotoAndStop(2); FFDec's deobfuscated text lost the 2.
const UNPOPPED = '2; //unpopped\nvar _temp_1 = 1;\nvar _temp_1 = "gotoAndStop";\n_root[_temp_1]();\n';
const CLEAN_REWRITTEN = 'n++;\n';

async function run(as3: boolean, failSecond = false, unpopped = false) {
  const dir = await mkdtemp(join(tmpdir(), 'swf-avm1-deobf-'));
  dirs.push(dir);
  const swf = join(dir, 'in.swf');
  await writeFile(swf, 'FWS\x09rest');
  const jar = join(dir, 'ffdec-cli.jar');
  await writeFile(jar, 'jar');
  const workDir = join(dir, 'work');
  await mkdir(workDir);
  let xml = await readFile(join(root, 'test', 'fixtures', 'clickgoto', 'structure.xml'), 'utf8');
  if (!as3) xml = xml.replace('actionScript3="true"', 'actionScript3="false"');
  const write = async (p: string, text: string) => {
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, text);
  };
  const calls: string[][] = [];
  const spawner: FfdecSpawner = async (req) => {
    calls.push(req.args);
    if (req.args[0] === '-swf2xml') {
      await writeFile(req.args[2]!, xml);
    } else if (req.args.includes('script') && req.args[0] === '-config') {
      if (failSecond) throw new Error('export failed');
      const out = req.args[req.args.length - 2]!;
      await write(join(out, 'scripts', 'DefineSprite_1', 'a.as'), DEOBFUSCATED);
      await write(join(out, 'scripts', 'frame_1', 'DoAction.as'), CLEAN_REWRITTEN);
      await write(join(out, 'scripts', 'DefineSprite_2', 'b.as'), unpopped ? UNPOPPED : 'stop();\n');
    } else {
      await mkdir(join(workDir, 'shapes'), { recursive: true });
      await write(join(workDir, 'scripts', 'DefineSprite_1', 'a.as'), OBFUSCATED);
      await write(join(workDir, 'scripts', 'frame_1', 'DoAction.as'), CLEAN);
      await write(join(workDir, 'scripts', 'DefineSprite_2', 'b.as'), OBFUSCATED);
    }
    return { stdout: '', stderr: '' };
  };
  await unpack({ swfPath: swf, workDir, ffdecJarPath: jar, spawner, acceptAvm1: true });
  const read = (rel: string) => readFile(join(workDir, 'scripts', rel), 'utf8');
  return { calls, workDir, obf: await read('DefineSprite_1/a.as'), obf2: await read('DefineSprite_2/b.as'), clean: await read('frame_1/DoAction.as') };
}

describe('AVM1 stack forms: deobfuscated export for those scripts only', () => {
  it('hasStackForms sees §§push, §§pop and §§constant, not an escaped name', () => {
    expect(hasStackForms(OBFUSCATED)).toBe(true);
    expect(hasStackForms(DEOBFUSCATED)).toBe(false);
    expect(hasStackForms(CLEAN)).toBe(false);
  });

  it('replaces the script with stack forms and keeps the clean one as plainly exported', async () => {
    const r = await run(false);
    expect(r.calls[2]).toEqual(['-config', 'autoDeobfuscate=1', '-export', 'script', join(r.workDir, 'deobfuscated'), expect.any(String)]);
    expect(r.obf).toBe(DEOBFUSCATED);
    expect(r.clean).toBe(CLEAN);
  });

  it('keeps the plain export for every script of the file when one deobfuscated text lost pushed values', async () => {
    expect(hasUnpoppedValues(UNPOPPED)).toBe(true);
    expect(hasUnpoppedValues(DEOBFUSCATED)).toBe(false);
    const r = await run(false, false, true);
    expect(r.obf).toBe(OBFUSCATED);
    expect(r.obf2).toBe(OBFUSCATED);
    expect(r.clean).toBe(CLEAN);
  });

  it('keeps the plain export when the second export fails, and does no third call for AS3', async () => {
    const failed = await run(false, true);
    expect(failed.obf).toBe(OBFUSCATED);
    const as3 = await run(true);
    expect(as3.calls).toHaveLength(2);
  });

  it('the AVM1 parser reads an escaped name left by the obfuscator as the name itself', () => {
    const stmts = parseEventScript(DEOBFUSCATED);
    expect(JSON.stringify(stmts)).toContain('"\\u0010!2"');
  });
});
