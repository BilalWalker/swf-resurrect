// Qualified names of game classes: getQualifiedClassName gives `pkg::Name`, getDefinitionByName takes it back.
import { describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { Player } from '../../template/runtime/player';
import type { SceneJson } from '../../template/runtime/scene';
import { FakeBackend } from '../support/fakeBackend';
import { ApplicationDomain, Sprite, getDefinitionByName, getQualifiedClassName, getQualifiedSuperclassName, registerDefinitions } from '../../template/shim';

class Base extends Sprite {}
class Field extends Base {}
class Plain {}
class Loose {}
registerDefinitions({ 'qn.controls.Base': Base, 'qn.controls.Field': Field, QnPlain: Plain });

describe('qualified names of game classes', () => {
  it('getQualifiedClassName gives pkg::Name for an instance and for the class', () => {
    expect(getQualifiedClassName(new Field())).toBe('qn.controls::Field');
    expect(getQualifiedClassName(Field)).toBe('qn.controls::Field');
  });
  it('a class with no package keeps its plain name; a Shim class its short name; an unknown class its function name', () => {
    expect(getQualifiedClassName(new Plain())).toBe('QnPlain');
    expect(getQualifiedClassName(new Sprite())).toBe('Sprite');
    expect(getQualifiedClassName(Loose)).toBe('Loose');
  });
  it('getDefinitionByName takes both forms, and the name getQualifiedClassName gave', () => {
    expect(getDefinitionByName('qn.controls.Field')).toBe(Field);
    expect(getDefinitionByName('qn.controls::Field')).toBe(Field);
    expect(getDefinitionByName(getQualifiedClassName(new Field()))).toBe(Field);
    expect(() => getDefinitionByName('qn.controls::Missing')).toThrow(/#1065.*qn\.controls::Missing/);
  });
  it('ApplicationDomain takes the pkg::Name form too', () => {
    expect(ApplicationDomain.currentDomain.hasDefinition('qn.controls::Field')).toBe(true);
    expect(ApplicationDomain.currentDomain.getDefinition('qn.controls::Field')).toBe(Field);
  });
  it('getQualifiedSuperclassName walks up: game class, Shim class, Object, null', () => {
    expect(getQualifiedSuperclassName(new Field())).toBe('qn.controls::Base');
    expect(getQualifiedSuperclassName(Base)).toBe('Sprite');
    expect(getDefinitionByName(getQualifiedSuperclassName(Field)!)).toBe(Base);
    expect(getQualifiedSuperclassName(Plain)).toBe('Object');
    expect(getQualifiedSuperclassName(Object)).toBeNull();
    expect(getQualifiedSuperclassName(null)).toBeNull();
  });
  it('the first name a class is registered under is kept', () => {
    registerDefinitions({ 'qn.other.Alias': Field });
    expect(getQualifiedClassName(Field)).toBe('qn.controls::Field');
    expect(getDefinitionByName('qn.other::Alias')).toBe(Field);
  });
  it('a class the Player registered by its short name still gives pkg::Name', () => {
    class Linked extends Sprite {}
    const scene: SceneJson = {
      formatVersion: 3,
      stage: { width: 10, height: 10, backgroundColor: '#ffffff', frameRate: 10 },
      rootSymbolId: 0,
      symbols: {
        '0': { type: 'sprite', frameCount: 1, frames: [[{ depth: 1, symbolId: 1, matrix: [1, 0, 0, 1, 0, 0], colorTransform: [1, 1, 1, 1, 0, 0, 0, 0], name: 'field' }]], labels: [] },
        '1': { type: 'sprite', className: 'qn.linked.Linked', frameCount: 1, frames: [[]], labels: [] },
      },
    };
    registerDefinitions({ 'qn.linked.Linked': Linked });
    const player = new Player({ scene, backend: new FakeBackend(), clock: new ManualClock(), classRegistry: { 'qn.linked.Linked': Linked }, shapeBounds: new Map() });
    const placed = player.root.getChildAt(0);
    expect(placed).toBeInstanceOf(Linked);
    expect(getQualifiedClassName(placed)).toBe('qn.linked::Linked');
    expect(getDefinitionByName(getQualifiedClassName(placed))).toBe(Linked);
    // toString keeps the short name the Player registered.
    expect(String(placed)).toBe('[object Linked]');
  });
});
