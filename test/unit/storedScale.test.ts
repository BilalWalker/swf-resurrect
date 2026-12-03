// A class of the game may override scaleX and scaleY (a component that reports width / startWidth). The runtime draws,
// measures and hit-tests with the stored scale, so the override never reaches the matrix.
import { describe, expect, it } from 'vitest';
import { transformMatrix } from '../../template/runtime/affine';
import { ManualClock } from '../../template/runtime/clock';
import { buildHitView, NodeRegistry } from '../../template/runtime/stageTree';
import { Point } from '../../template/shim/Point';
import { Sprite } from '../../template/shim/Sprite';
import { FakeBackend } from '../support/fakeBackend';
import { playerOn } from '../support/playerOn';

/** As a UI component before it has a size: the scale it reports is not a number. */
class Odd extends Sprite {
  override get scaleX(): number {
    return NaN;
  }
  override set scaleX(_v: number) {
    // a component turns this into a size; nothing is stored
  }
  override get scaleY(): number {
    return NaN;
  }
  override set scaleY(_v: number) {
    // as scaleX
  }
}

describe('the stored scale', () => {
  it('the matrix of an object with an overridden scaleX is made from the stored scale', () => {
    const o = new Odd();
    o.x = 5;
    o.y = 7;
    expect(o.scaleX).toBeNaN();
    expect([o._scaleX, o._scaleY]).toEqual([1, 1]);
    expect(transformMatrix(o)).toEqual([1, 0, -0, 1, 5, 7]);
  });

  it('localToGlobal, globalToLocal and mouseX go through it', () => {
    const player = playerOn(new ManualClock());
    const o = new Odd();
    o.x = 10;
    player.stage.addChild(o);
    const g = o.localToGlobal(new Point(1, 2));
    expect([g.x, g.y]).toEqual([11, 2]);
    const l = o.globalToLocal(new Point(11, 2));
    expect([l.x, l.y]).toEqual([1, 2]);
    player.dispatchMouseMove(30, 4);
    expect([o.mouseX, o.mouseY]).toEqual([20, 4]);
  });

  it('the backend and the hit view get the stored scale', () => {
    const backend = new FakeBackend();
    const reg = new NodeRegistry();
    const o = new Odd();
    const node = backend.createContainer();
    reg.register(o, node);
    o.x = 3;
    reg.syncTree(backend, o);
    expect([node.transform.scaleX, node.transform.scaleY, node.transform.x]).toEqual([1, 1, 3]);
    const view = buildHitView(o);
    expect([view.scaleX, view.scaleY]).toEqual([1, 1]);
  });

  it('a timeline placement writes the stored scale and does not call the setters', () => {
    const backend = new FakeBackend();
    const reg = new NodeRegistry();
    const o = new Odd();
    reg.register(o, backend.createContainer());
    reg.applyTransform(backend, o, { x: 1, y: 2, scaleX: 2, scaleY: 3, rotationDeg: 0 });
    expect([o._scaleX, o._scaleY]).toEqual([2, 3]);
    expect(transformMatrix(o)).toEqual([2, 0, -0, 3, 1, 2]);
  });

  it('a plain Sprite is unchanged: scaleX and the stored scale are one value', () => {
    const s = new Sprite();
    s.scaleX = 2;
    s.scaleY = -1;
    expect([s._scaleX, s._scaleY, s.scaleX, s.scaleY]).toEqual([2, -1, 2, -1]);
  });
});
