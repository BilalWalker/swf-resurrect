// Fetches the binary data that classes are linked to (classes.ts `embeddedBinaries`) before the Player starts, so a
// ByteArray subclass has its bytes when it is constructed (Flash embeds them: DefineBinaryData).
import { setEmbeddedBytesLookup } from '../shim/ByteArray';
import { namedLimit } from '../shim/errorSink';
import { startInOrder } from './fetchPool';

/** Fetches each file (`assetBase` + path) and installs the lookup by class (or a class it extends). */
export async function loadEmbeddedBinaries(list: ReadonlyArray<readonly [Function, string]>, assetBase = 'assets/', onItem?: () => void): Promise<void> {
  const byClass = new Map<Function, Uint8Array>();
  const fetched = startInOrder(list, async ([, path]) => {
    const response = await fetch(assetBase + path);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
  });
  for (let i = 0; i < list.length; i++) {
    const [cls, path] = list[i];
    const got = await fetched[i];
    if (got.ok) byClass.set(cls, got.value);
    else {
      namedLimit(`embedded-binary-not-loaded:${path}`, 'the embedded binary data of a class could not be loaded; its ByteArray is empty');
    }
    onItem?.();
  }
  setEmbeddedBytesLookup((cls) => {
    for (let c: unknown = cls; typeof c === 'function' && c !== Function.prototype; c = Object.getPrototypeOf(c)) {
      const bytes = byClass.get(c);
      if (bytes !== undefined) return bytes;
    }
    return null;
  });
}
