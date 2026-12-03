import { describe, expect, it } from 'vitest';
import { ApplicationDomain, LoaderContext, SecurityDomain } from '../../template/shim';

describe('flash.system.LoaderContext and SecurityDomain stubs', () => {
  it('a LoaderContext starts with the documented defaults', () => {
    const c = new LoaderContext();
    expect([c.checkPolicyFile, c.applicationDomain, c.securityDomain, c.parameters]).toEqual([false, null, null, null]);
    expect([c.allowCodeImport, c.allowLoadBytesCodeExecution]).toEqual([true, true]);
  });

  it('keeps what the constructor is given', () => {
    const domain = ApplicationDomain.currentDomain;
    const security = SecurityDomain.currentDomain;
    const c = new LoaderContext(true, domain, security);
    expect(c.checkPolicyFile).toBe(true);
    expect(c.applicationDomain).toBe(domain);
    expect(c.securityDomain).toBe(security);
  });

  it('SecurityDomain.currentDomain is one object', () => {
    expect(SecurityDomain.currentDomain).toBeInstanceOf(SecurityDomain);
    expect(SecurityDomain.currentDomain).toBe(SecurityDomain.currentDomain);
  });
});
