import { describe, expect, it } from 'vitest';
import { IllegalOperationError, flash_utils_Proxy, isFlashProxy, proxyValues } from '../../template/shim';
import { takeNamedLimits } from '../../template/shim/errorSink';

/** A bag behind the flash_proxy methods, as a translated class is emitted: fields with values, methods public. */
class Bag extends flash_utils_Proxy {
  store: Record<string, unknown> = {};
  names: string[] = [];
  log: string[] = [];
  override getProperty(name: any): any {
    this.log.push(`get ${name}`);
    return this.store[name];
  }
  override setProperty(name: any, value: any): void {
    this.log.push(`set ${name}`);
    if (!(name in this.store)) this.names.push(name);
    this.store[name] = value;
  }
  override hasProperty(name: any): boolean {
    return name in this.store;
  }
  override deleteProperty(name: any): boolean {
    this.log.push(`delete ${name}`);
    this.names = this.names.filter((n) => n !== name);
    return delete this.store[name];
  }
  override nextNameIndex(index: number): number {
    return index >= this.names.length ? 0 : index + 1;
  }
  override nextName(index: number): string | null {
    return this.names[index - 1] ?? null;
  }
  override nextValue(index: number): any {
    return `value of ${this.names[index - 1]}`;
  }
  count(): number {
    return this.names.length;
  }
}

const dyn = (o: unknown): Record<string, any> => o as Record<string, any>;

describe('flash.utils.Proxy', () => {
  it('sends names that are not members to getProperty and setProperty', () => {
    const b = new Bag();
    dyn(b).apple = 3;
    expect(dyn(b).apple).toBe(3);
    expect(b.log).toEqual(['set apple', 'get apple']);
    expect(b.store).toEqual({ apple: 3 });
    expect(Object.prototype.hasOwnProperty.call(b.store, 'apple')).toBe(true);
  });

  it('keeps fields and methods of the class off the flash_proxy methods', () => {
    const b = new Bag();
    b.names = ['x'];
    expect(b.count()).toBe(1);
    expect(b.log).toEqual([]);
    expect(b instanceof Bag).toBe(true);
    expect(isFlashProxy(b)).toBe(true);
    expect(isFlashProxy({})).toBe(false);
  });

  it('a method called on the object sees the object, not a bare target', () => {
    class Self extends flash_utils_Proxy {
      override getProperty(name: any): any {
        return `got ${name}`;
      }
      read(): unknown {
        return dyn(this).anything;
      }
    }
    expect(new Self().read()).toBe('got anything');
  });

  it('answers the in operator and hasOwnProperty with hasProperty', () => {
    const b = new Bag();
    dyn(b).apple = 1;
    expect('apple' in b).toBe(true);
    expect('pear' in b).toBe(false);
    expect('count' in b).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(b, 'apple')).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(b, 'pear')).toBe(false);
  });

  it('delete calls deleteProperty and does not throw when it gives false', () => {
    const b = new Bag();
    dyn(b).apple = 1;
    delete dyn(b).apple;
    expect(delete dyn(b).never).toBe(true);
    expect(b.log).toEqual(['set apple', 'delete apple', 'delete never']);
    expect('apple' in b).toBe(false);
  });

  it('for-in walks nextNameIndex and nextName, and not the fields', () => {
    const b = new Bag();
    dyn(b).apple = 1;
    dyn(b).pear = 2;
    const keys: string[] = [];
    for (const k in b) keys.push(k);
    expect(keys).toEqual(['apple', 'pear']);
    expect(Object.keys(b)).toEqual(['apple', 'pear']);
  });

  it('for each walks nextValue', () => {
    const b = new Bag();
    dyn(b).apple = 1;
    dyn(b).pear = 2;
    expect(proxyValues(b)).toEqual(['value of apple', 'value of pear']);
    const seen: unknown[] = [];
    for (const v of b as unknown as Iterable<unknown>) seen.push(v);
    expect([...b._values()]).toEqual(seen);
    expect(seen).toEqual(['value of apple', 'value of pear']);
  });

  it('a call goes to callProperty when the class overrides it', () => {
    class Calls extends flash_utils_Proxy {
      target: Record<string, any> = { twice: (n: number) => n * 2, plain: 7 };
      override getProperty(name: any): any {
        return this.target[name];
      }
      override callProperty(name: any, ...rest: any[]): any {
        return `called ${name}(${rest.join(',')}) = ${this.target[name](...rest)}`;
      }
    }
    const c = dyn(new Calls());
    expect(c.twice(4)).toBe('called twice(4) = 8');
    expect(c.plain).toBe(7);
    expect(c.missing).toBeUndefined();
  });

  it('a function value is given as it is when callProperty is not overridden', () => {
    const b = new Bag();
    const f = (): number => 5;
    dyn(b).f = f;
    expect(dyn(b).f).toBe(f);
    expect(dyn(b).f()).toBe(5);
  });

  it('a name in _proxyFixedNames is a member before it has a value', () => {
    class Declared extends flash_utils_Proxy {
      static readonly _proxyFixedNames = ['owner'];
      declare owner: object | null;
      sets = 0;
      constructor(owner: object) {
        super();
        this.owner = owner;
      }
      override getProperty(name: any): any {
        return `dynamic ${name}`;
      }
      override setProperty(_name: any, _value: any): void {
        this.sets++;
      }
    }
    class Sub extends Declared {
      static readonly _proxyFixedNames = ['extra'];
      declare extra: number;
    }
    const owner = {};
    const d = new Sub(owner);
    expect(d.owner).toBe(owner);
    expect(d.extra).toBeUndefined();
    d.extra = 4;
    expect(d.extra).toBe(4);
    expect(d.sets).toBe(0);
    expect(dyn(d).other).toBe('dynamic other');
  });

  it('a declared field with no value and no listing goes to setProperty', () => {
    class Bare extends flash_utils_Proxy {
      declare owner: object | null;
      seen: string[] = [];
      override setProperty(name: any, _value: any): void {
        this.seen.push(name);
      }
    }
    const b = new Bare();
    b.owner = {};
    expect(b.seen).toEqual(['owner']);
  });

  it('the methods that are not overridden throw IllegalOperationError', () => {
    const p = dyn(new (class extends flash_utils_Proxy {})());
    expect(() => p.x).toThrow(IllegalOperationError);
    expect(() => (p.x = 1)).toThrow(/#2089.*setProperty/);
    expect(() => 'x' in p).toThrow(/#2091/);
    expect(() => delete p.x).toThrow(/#2092/);
    expect(() => p.nextValue(1)).toThrow(/#2107/);
    expect(p.isAttribute('x')).toBe(false);
  });

  it('an enumeration with no nextNameIndex gives no names and says so', () => {
    takeNamedLimits();
    const p = new (class extends flash_utils_Proxy {})();
    const keys: string[] = [];
    for (const k in p) keys.push(k);
    expect(keys).toEqual([]);
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['proxy-enumeration-not-implemented']);
  });

  it('symbol keys never reach the flash_proxy methods', () => {
    const b = new Bag();
    expect(dyn(b)[Symbol.toPrimitive as never]).toBeUndefined();
    expect(String(Object.prototype.toString.call(b))).toBe('[object Object]');
    expect(b.log).toEqual([]);
  });
});
