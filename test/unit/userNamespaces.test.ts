// Members in user namespaces (Box2D's b2internal). Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { stripUserNamespaces } from '../../src/translate/userNamespaces';

const NS = `package Box2D.Common
{
   public namespace b2internal = "http://www.box2d.org/ns/b2internal";
}
`;
const WORLD = `package Box2D.Dynamics
{
   import Box2D.Common.b2internal;
   use namespace b2internal;
   public class World
   {
      b2internal var m_listener:Object;
      b2internal var m_count:int = 0;
      public function World()
      {
         super();
         b2internal::m_listener = null;
         this.b2internal::m_count = 2;
      }
      b2internal function step(dt:Number):void
      {
         m_count++;
      }
      override b2internal function toString():String { return "w"; }
   }
}
`;
const MANAGER = `package Box2D.Dynamics
{
   import Box2D.Common.b2internal;
   use namespace b2internal;
   public class Manager
   {
      b2internal var m_world:World;
      public function Manager(w:World)
      {
         m_world = w;
         if (m_world.m_listener) { m_world.step(1); }
      }
   }
}
`;

describe('user namespaces', () => {
  it('removes ns:: of the namespaces a file opens or declares members in, keeping lines', () => {
    const out = stripUserNamespaces(WORLD);
    expect(out.split('\n').length).toBe(WORLD.split('\n').length);
    expect(out).toContain('         m_listener = null;');
    expect(out).toContain('this.m_count = 2;');
    expect(stripUserNamespaces('var a = AS3::x; // b2internal::y')).toBe('var a = AS3::x; // b2internal::y');
  });
  it('reads ns members as public and drops use namespace and the namespace declaration', () => {
    const sc = { formatVersion: 1, rootSymbolId: 0, symbols: {} } as unknown as SceneJson;
    const r = planTranslate(
      [{ className: 'Box2D.Common.b2internal', source: NS }, { className: 'Box2D.Dynamics.World', source: WORLD }, { className: 'Box2D.Dynamics.Manager', source: MANAGER }],
      sc, tsSyntaxCheck, [], undefined, 'all',
    );
    const world = r.classes.find((c) => c.className === 'Box2D.Dynamics.World')!;
    const manager = r.classes.find((c) => c.className === 'Box2D.Dynamics.Manager')!;
    for (const c of [world, manager]) expect(c.diagnostics.filter((d) => d.kind === 'unsupported-construct')).toEqual([]);
    expect(world.text).toContain('public declare m_listener: any;');
    expect(world.text).toContain('public m_count: number = 0;');
    expect(world.text).toContain('this.m_listener = null;');
    expect(world.text).toContain('this.m_count = 2;');
    expect(world.text).toContain('public step(dt: number): void {');
    expect(world.text).toContain('this.m_count++;');
    expect(manager.text).toContain('public declare m_world: World | null;');
    expect(manager.text).toContain('this.m_world = w;');
    expect(manager.text).toContain('this.m_world.step(1);');
    expect(tsSyntaxCheck(world.text)).toEqual([]);
    expect(tsSyntaxCheck(manager.text)).toEqual([]);
  });
});
