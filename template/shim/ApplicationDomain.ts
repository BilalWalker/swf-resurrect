import { definitionNames, getDefinitionByName, hasDefinitionNamed } from './utils';

/** Flash also takes `package::Class`; the registry is keyed by `package.Class`. */
function plainName(name: string): string {
  return String(name).replace('::', '.');
}

/**
 * flash.system.ApplicationDomain: the classes that code can find by name.
 *
 * A converted project is one bundle, so there is one set of classes: `currentDomain`, and every domain made with
 * `new ApplicationDomain(...)`, read the registry that `getDefinitionByName` reads (utils.ts). `parentDomain` is what
 * the constructor was given; that of `currentDomain` is null, where Flash gives the system domain.
 */
export class ApplicationDomain {
  private static _current: ApplicationDomain | null = null;
  static get currentDomain(): ApplicationDomain {
    ApplicationDomain._current ??= new ApplicationDomain();
    return ApplicationDomain._current;
  }
  readonly parentDomain: ApplicationDomain | null;
  constructor(parentDomain: ApplicationDomain | null = null) {
    this.parentDomain = parentDomain;
  }
  /** The class registered under `name`. Throws like Flash's ReferenceError when there is none. */
  getDefinition(name: string): any {
    return getDefinitionByName(plainName(name));
  }
  hasDefinition(name: string): boolean {
    return hasDefinitionNamed(plainName(name));
  }
  /** Every registered name, sorted. */
  getQualifiedDefinitionNames(): string[] {
    return definitionNames();
  }
}
