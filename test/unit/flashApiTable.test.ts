import { describe, expect, it } from 'vitest';
import { FLASH_API_TABLE, entryOf, policyOf } from '../../src/translate/flashApiTable';

const STUB = [
  'flash.media.Sound', 'flash.media.SoundChannel', 'flash.media.SoundTransform', 'flash.media.SoundLoaderContext', 'flash.media.SoundMixer',
  'flash.net.navigateToURL',
  'flash.net.LocalConnection', 'flash.system.Security', 'flash.system.System', 'flash.system.LoaderContext', 'flash.system.SecurityDomain', 'flash.external.ExternalInterface',
  'flash.net.SharedObject',
  // Microphone left the gap list (2026-12-03): a stub that is muted, as when the user denies access.
  'flash.media.Microphone',
  // The right-click menu is the browser's: the three classes are silent stubs.
  'flash.ui.ContextMenu', 'flash.ui.ContextMenuBuiltInItems', 'flash.ui.ContextMenuItem',
];
// Stream 5: the loading classes left the stub list and are real (over the project's own side files).
const REAL = [
  'flash.geom.Point', 'flash.geom.Matrix', 'flash.geom.ColorTransform', 'flash.system.Capabilities', 'flash.system.ApplicationDomain',
  'flash.geom.Vector3D', 'flash.geom.Matrix3D', 'flash.geom.PerspectiveProjection', 'flash.geom.Transform',
  'flash.utils.ByteArray', 'flash.text.Font', 'flash.text.StyleSheet', 'flash.utils.Endian', 'flash.errors.IOError', 'flash.errors.EOFError', 'flash.net.URLRequest', 'flash.net.URLLoader', 'flash.net.URLVariables', 'flash.display.Loader', 'flash.display.LoaderInfo',
  // The user moved BitmapData and Bitmap from gap to real (2026-12-02).
  'flash.display.BitmapData', 'flash.display.Bitmap', 'flash.display.BitmapDataChannel', 'flash.display.PixelSnapping',
  // The user moved E4X from gap to real (2026-12-03, translate D11).
  'XML', 'XMLList',
];
const GAP = [
  'flash.utils.getDefinitionByName', 'flash.net.NetConnection',
  'flash.net.NetStream', 'flash.media.Video', 'flash.net.Socket', 'flash.net.XMLSocket',
  'flash.net.FileReference', 'flash.media.Camera', 'flash.display3D.Context3D',
];
const CAN_STALL = ['flash.media.Sound', 'flash.media.SoundChannel', 'flash.media.Microphone', 'flash.net.LocalConnection'];

describe('Flash_API_Table', () => {
  it('gives each listed class its policy and a reason', () => {
    for (const q of STUB) expect(policyOf(q), q).toBe('stub');
    for (const q of GAP) expect(policyOf(q), q).toBe('gap');
    for (const q of REAL) expect(policyOf(q), q).toBe('real');
    for (const q of [...STUB, ...GAP, ...REAL]) expect(entryOf(q)?.reason.length, q).toBeGreaterThan(0);
  });

  it('has no entry beyond the listed ones, and no duplicates', () => {
    const names = FLASH_API_TABLE.map((e) => e.qualified);
    expect(new Set(names).size).toBe(names.length);
    expect(names.filter((n) => ![...STUB, ...GAP, ...REAL].includes(n))).toEqual([]);
  });

  it('answers absent for an unknown class, with or without a member', () => {
    expect(policyOf('com.example.Nothing')).toBe('absent');
    expect(policyOf('com.example.Nothing', 'play')).toBe('absent');
  });

  it('answers absent for a member that a stub entry does not list, and stub for one it lists', () => {
    expect(policyOf('flash.media.Sound', 'play')).toBe('stub');
    expect(policyOf('flash.media.Sound', 'extract')).toBe('absent');
    expect(policyOf('flash.net.SharedObject', 'getLocal')).toBe('stub');
    expect(policyOf('flash.net.SharedObject', 'nope')).toBe('absent');
  });

  it('keeps the policy of gap and real classes for any member', () => {
    expect(policyOf('flash.display.BitmapData', 'getPixel')).toBe('real');
    expect(policyOf('XML', 'children')).toBe('real');
    expect(policyOf('flash.geom.Matrix', 'identity')).toBe('real');
    expect(policyOf('flash.geom.Point', 'distance')).toBe('real');
  });

  it('marks every No_Event class canStall, and no other class', () => {
    for (const q of CAN_STALL) expect(entryOf(q)?.canStall, q).toBe(true);
    const others = FLASH_API_TABLE.filter((e) => !CAN_STALL.includes(e.qualified));
    for (const e of others) expect(e.canStall, e.qualified).toBeUndefined();
  });

  it('gives every stub entry members, and gap and real entries none', () => {
    for (const e of FLASH_API_TABLE) {
      if (e.policy === 'stub') expect(e.members?.length, e.qualified).toBeGreaterThan(0);
      else expect(e.members, e.qualified).toBeUndefined();
    }
  });

  it('points every stubObject neutral at a stub class (or the built-in Object)', () => {
    const shortNames = new Set(FLASH_API_TABLE.filter((e) => e.policy === 'stub').map((e) => e.qualified.split('.').pop()));
    for (const e of FLASH_API_TABLE) {
      for (const m of e.members ?? []) {
        if (typeof m.neutral === 'object' && m.neutral !== null && 'stubObject' in m.neutral) {
          const target = m.neutral.stubObject;
          expect(target === 'Object' || shortNames.has(target), `${e.qualified}.${m.name} -> ${target}`).toBe(true);
        }
      }
    }
  });

  it('names no game or sample', () => {
    const text = JSON.stringify(FLASH_API_TABLE).toLowerCase();
    for (const s of ['spacer', 'entity_game', 'clickgoto', 'joystick', 'slider', 'tweendemo']) expect(text.includes(s), s).toBe(false);
  });
});
