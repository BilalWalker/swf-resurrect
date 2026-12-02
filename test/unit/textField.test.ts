// TextField, InteractiveObject and the Hit_Target of a TextField (as3-coverage task 16.1, 16.2).
// Validates: Requirements 15.1 to 15.4, 15.7, 15.9
import { afterEach, describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { Player } from '../../template/runtime/player';
import type { DisplayListEntry, SceneJson } from '../../template/runtime/scene';
import { takeNamedLimits } from '../../template/shim/errorSink';
import { Stage } from '../../template/shim/Stage';
import { MouseEvent } from '../../template/shim/events';
import { InteractiveObject } from '../../template/shim/InteractiveObject';
import { DisplayObjectContainer, Sprite } from '../../template/shim/Sprite';
import { TextField } from '../../template/shim/TextField';
import { setTextMeasure } from '../../template/shim/textMeasure';
import { FakeBackend } from '../support/fakeBackend';
afterEach(() => setTextMeasure(null));
describe('TextField shim', () => {
  it('has the defaults of Requirement 15.4', () => {
    const t = new TextField();
    expect([t.text, t.textColor, t.width, t.height, t.selectable, t.textWidth]).toEqual(['', 0, 100, 100, true, 0]);
  });
  it('width and height set the box and never the scale', () => {
    const t = new TextField();
    t.width = 250;
    t.height = 40;
    expect([t.width, t.height, t.scaleX, t.scaleY]).toEqual([250, 40, 1, 1]);
  });
  it('textWidth is valid in the same call as the text, from the injected function', () => {
    setTextMeasure((text, font) => text.length * 7 + (font.includes('Times New Roman') ? 0 : 1000));
    const t = new TextField();
    t.text = 'Score 10';
    expect(t.textWidth).toBe(56);
    t.text = '';
    expect(t.textWidth).toBe(0);
  });
  it('is an InteractiveObject, as is a container', () => {
    expect(new TextField()).toBeInstanceOf(InteractiveObject);
    expect(new Sprite()).toBeInstanceOf(InteractiveObject);
    expect(new Sprite()).toBeInstanceOf(DisplayObjectContainer);
  });
  it('records the device-font Named_Limit', () => {
    takeNamedLimits();
    new TextField();
    expect(takeNamedLimits().map((l) => l.id)).toContain('device-font-metrics');
  });
});
const ID_CT: DisplayListEntry['colorTransform'] = [1, 1, 1, 1, 0, 0, 0, 0];
describe('TextField on the Player', () => {
  const scene: SceneJson = {
    formatVersion: 2,
    stage: { width: 200, height: 100, backgroundColor: '#ffffff', frameRate: 10 },
    rootSymbolId: 0,
    symbols: { '0': { type: 'sprite', frameCount: 1, frames: [[]], labels: [] } },
  };
  function rig() {
    const backend = new FakeBackend();
    const player = new Player({ scene, backend, clock: new ManualClock(), classRegistry: {}, shapeBounds: new Map() });
    const tf = new TextField();
    tf.x = 10;
    tf.y = 10;
    tf.width = 50;
    tf.height = 20;
    tf.text = 'Hi';
    tf.textColor = 0xff0000;
    const holder = new Sprite();
    holder.addChild(tf);
    (player.root as Sprite).addChild(holder);
    return { backend, player, tf, holder };
  }
  it('draws its text through the backend and clears it', () => {
    const { backend, player, tf } = rig();
    player.update();
    const node = backend.liveNodes.find((n) => n.text !== null);
    expect(node?.text).toEqual({ text: 'Hi', color: 0xff0000, width: 50, height: 20 });
    tf.text = '';
    player.update();
    expect(node?.text).toBeNull();
  });
  it('a click on it targets the TextField and bubbles to its parent', () => {
    const { player, tf, holder } = rig();
    const seen: [unknown, unknown][] = [];
    holder.addEventListener(MouseEvent.CLICK, (e) => seen.push([e.target, e.currentTarget]));
    player.dispatchClick(20, 15);
    expect(seen).toEqual([[tf, holder]]);
  });
  it('with mouseEnabled false the click goes to the parent', () => {
    const { player, tf, holder } = rig();
    tf.mouseEnabled = false;
    const seen: unknown[] = [];
    holder.addEventListener(MouseEvent.CLICK, (e) => seen.push(e.target));
    player.dispatchClick(20, 15);
    expect(seen).toEqual([holder]);
  });
});
describe('TextField on the Stage', () => {
  it('records textfield-on-stage-not-hit when it becomes a direct Stage child, not when inside a Sprite', () => {
    takeNamedLimits();
    const stage = new Stage();
    stage._children.push(new Sprite()); // the root clip slot
    new Sprite().addChild(new TextField());
    takeNamedLimits();
    stage.addChild(new Sprite());
    expect(takeNamedLimits()).toEqual([]);
    stage.addChild(new TextField());
    stage.addChild(new TextField());
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['device-font-metrics', 'textfield-on-stage-not-hit']);
  });
});
describe('TextField placed from a text symbol', () => {
  const scene: SceneJson = {
    formatVersion: 4,
    stage: { width: 200, height: 100, backgroundColor: '#ffffff', frameRate: 10 },
    rootSymbolId: 0,
    symbols: {
      '0': {
        type: 'sprite',
        frameCount: 1,
        frames: [[
          { depth: 1, symbolId: 5, matrix: [1, 0, 0, 1, 30, 40], colorTransform: ID_CT, name: 'score' },
          { depth: 2, symbolId: 6, matrix: [1, 0, 0, 1, 0, 0], colorTransform: ID_CT, name: '' },
        ]],
        labels: [],
      },
      '5': { type: 'text', box: { x: -2, y: -3, width: 60, height: 20 }, text: '444', size: 24, color: 0xffff99, align: 'center', font: 'Straker', variable: 'pts' },
      '6': { type: 'text', box: { x: 0, y: 0, width: 80, height: 18 }, text: '', size: 12, color: 0, align: 'left', input: true, selectable: true },
    },
  };
  it('is a TextField with the box, text, colour and layout of the symbol, and draws them', () => {
    const backend = new FakeBackend();
    const player = new Player({ scene, backend, clock: new ManualClock(), classRegistry: {}, shapeBounds: new Map() });
    player.update();
    const [score, input] = (player.root as Sprite)._children as TextField[];
    expect(score).toBeInstanceOf(TextField);
    expect([score!.name, score!.x, score!.y, score!.text, score!.textColor, score!.width, score!.height]).toEqual(['score', 30, 40, '444', 0xffff99, 60, 20]);
    expect([score!._box, score!._size, score!._align, score!._variable, score!._input, score!.selectable]).toEqual([{ x: -2, y: -3 }, 24, 'center', 'pts', false, false]);
    expect([input!._input, input!.selectable, input!.name]).toEqual([true, true, 'instance1']);
    expect(backend.liveNodes.map((n) => n.text).filter((t) => t !== null)).toEqual([
      { text: '444', color: 0xffff99, width: 60, height: 20, x: -2, y: -3, size: 24, align: 'center', font: 'Straker' },
    ]);
  });
  it('is hit over its box at the box origin', () => {
    const player = new Player({ scene, backend: new FakeBackend(), clock: new ManualClock(), classRegistry: {}, shapeBounds: new Map() });
    player.update();
    const score = (player.root as Sprite)._children[0] as TextField;
    const seen: unknown[] = [];
    score.addEventListener(MouseEvent.CLICK, (e) => seen.push(e.target));
    player.dispatchClick(29, 38); // box starts at (28, 37)
    player.dispatchClick(27, 38);
    expect(seen).toEqual([score]);
  });
});
