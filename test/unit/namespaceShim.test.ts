import { describe, expect, it } from 'vitest';
import { Namespace } from '../../template/shim';

describe('the top-level Namespace class', () => {
  it('no argument: prefix and uri are empty', () => {
    const n = new Namespace();
    expect([n.prefix, n.uri]).toEqual(['', '']);
  });
  it('one argument is the URI; the prefix is undefined unless the URI is empty', () => {
    const n = new Namespace('cmodule.sample');
    expect([n.prefix, n.uri]).toEqual([undefined, 'cmodule.sample']);
    expect(new Namespace('').prefix).toBe('');
  });
  it('two arguments are prefix and URI', () => {
    const n = new Namespace('c', 'cmodule.sample');
    expect([n.prefix, n.uri]).toEqual(['c', 'cmodule.sample']);
  });
  it('copies a Namespace and takes one as the URI', () => {
    const a = new Namespace('p', 'u');
    const b = new Namespace(a);
    expect([b.prefix, b.uri]).toEqual(['p', 'u']);
    expect(new Namespace('q', a).uri).toBe('u');
  });
  it('is its URI as a string', () => {
    const n = new Namespace('p', 'http://example.test/ns');
    expect(String(n)).toBe('http://example.test/ns');
    expect(n.valueOf()).toBe('http://example.test/ns');
    expect(`${n}`).toBe('http://example.test/ns');
  });
});
