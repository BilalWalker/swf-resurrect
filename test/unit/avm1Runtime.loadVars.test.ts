// AVM1 LoadVars, loadVariables and loadVariablesNum over the project's side files (template/avm1/loadVars.ts).
import { afterEach, describe, expect, it } from 'vitest';
import { decodeVariables } from '../../template/avm1/loadVars';
import { unescapeAvm1 } from '../../template/avm1/globals';
import { setNetEnv } from '../../template/shim/netEnv';
import { takeNamedLimits } from '../../template/shim/errorSink';
import { frameUnit, clipEventUnit } from '../support/avm1RuntimeHarness';
import { entry, sceneOf, sprite, start, type Started } from '../support/avm1RuntimeScene';

let current: Started | null = null;
afterEach(() => {
  current?.done();
  current = null;
  setNetEnv(null);
});

function files(map: Record<string, string>): string[] {
  const asked: string[] = [];
  setNetEnv({
    async fetchFile(path) {
      asked.push(path);
      const text = map[path];
      return text === undefined ? { ok: false, bytes: null, message: 'HTTP 404' } : { ok: true, bytes: new TextEncoder().encode(text), message: '' };
    },
    async decodeImage() {
      throw new Error('no images here');
    },
  });
  return asked;
}

/** Lets the fetches resolve, then runs one frame step, which delivers them. */
async function arrive(t: Started): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
  t.step();
}

const stopRoot = sprite([[], []]);

describe('decodeVariables', () => {
  it('splits on & and =, URL-decodes, reads + as a space and drops empty names', () => {
    expect(decodeVariables('a=1&b=two+words&c=%C3%A9t%C3%A9&&=x&d', unescapeAvm1)).toEqual([['a', '1'], ['b', 'two words'], ['c', 'été'], ['d', '']]);
  });
});

describe('LoadVars', () => {
  it('load(url) delivers at a later frame step: onLoad(true), the variables as strings, loaded and the byte counts', async () => {
    const asked = files({ 'levels.txt': '﻿count=3&name=First+level' });
    current = start(sceneOf(stopRoot), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        s.stop();
        s.lv = rt.construct(s.LoadVars, []);
        s.lv.onLoad = (ok: boolean) => s.trace(`onLoad ${ok} ${s.lv.count} ${s.lv.name} ${typeof s.lv.count} ${s.lv.loaded} ${s.lv.getBytesLoaded() === s.lv.getBytesTotal()}`);
        s.trace(s.lv.load('levels.txt'));
        s.trace(`same frame ${s.lv.loaded}`);
      }),
    ]);
    await arrive(current);
    expect(asked).toEqual(['levels.txt']);
    expect(current.lines).toEqual(['true', 'same frame false', 'onLoad true 3 First level string true true']);
  });
  it('a missing file gives onData(undefined) and onLoad(false), and names the file', async () => {
    files({});
    takeNamedLimits();
    current = start(sceneOf(stopRoot), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        s.stop();
        s.lv = rt.construct(s.LoadVars, []);
        s.lv.onLoad = (ok: boolean) => s.trace(`onLoad ${ok}`);
        s.lv.load('missing.txt');
      }),
    ]);
    await arrive(current);
    expect(current.lines).toEqual(['onLoad false']);
    expect(current.limits()).toContain('url-not-found:missing.txt');
  });
  it('an own onData gets the raw text; toString writes the variables back URL-encoded', async () => {
    files({ 'd.txt': 'x=1' });
    current = start(sceneOf(stopRoot), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        s.stop();
        s.lv = rt.construct(s.LoadVars, []);
        s.lv.onData = (src: string) => s.trace(`raw ${src}`);
        s.lv.load('d.txt');
        const out = rt.construct(s.LoadVars, []);
        out.score = 10;
        out.player = 'A B';
        s.trace(out.toString());
      }),
    ]);
    await arrive(current);
    // Newest first, the AVM1 enumeration order (Ruffle LoadVars.toString walks the same keys).
    expect(current.lines).toEqual(['player=A%20B&score=10', 'raw x=1']);
  });
  it('sendAndLoad: a GET fills the target, the default POST is not sent and the target gets onLoad(false)', async () => {
    files({ 'hs.txt': 'top=99' });
    current = start(sceneOf(stopRoot), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        s.stop();
        const send = rt.construct(s.LoadVars, []);
        s.got = rt.construct(s.LoadVars, []);
        s.got.onLoad = (ok: boolean) => s.trace(`get ${ok} ${s.got.top}`);
        send.sendAndLoad('hs.txt', s.got, 'GET');
        s.post = rt.construct(s.LoadVars, []);
        s.post.onLoad = (ok: boolean) => s.trace(`post ${ok}`);
        send.sendAndLoad('submit.php', s.post);
      }),
    ]);
    await arrive(current);
    expect([...current.lines].sort()).toEqual(['get true 99', 'post false']);
    expect(current.limits()).toContain('url-post-not-sent');
  });
});

describe('loadVariables', () => {
  it('sets the variables on the target clip, then runs its data event; loadVariablesNum(url, 0) fills the root', async () => {
    files({ 'cfg.txt': 'speed=6&mode=hard' });
    const scene = sceneOf(sprite([[entry(1, 2, 'kid')], [entry(1, 2, 'kid')]]), { '2': sprite([[]]) });
    current = start(scene, [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.stop();
        s.loadVariables('cfg.txt', 'kid');
        s.loadVariablesNum('cfg.txt', 0);
        s.kid.onData = () => s.trace(`kid onData ${s.kid.speed}`);
      }),
      clipEventUnit('kd', 'root', 1, 1, ['data'], (self, s) => s.trace(`kid data ${self.mode}`)),
    ]);
    await arrive(current);
    expect(current.lines).toEqual(['kid data hard', 'kid onData 6']);
    expect(current.engine.root.obj['speed']).toBe('6');
  });
});
