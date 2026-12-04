// Starts an async load for each item with at most `limit` running at a time (real-games Requirement 26.8, design D44).
// The loaders await the results in the list's order, so what they record and the first error they report are the
// same as with a load one after another; only the waiting overlaps.

/** The outcome of one item: its value, or what it threw. Never rejects, so an outcome left unread raises nothing. */
export type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

/** The number of loads open at a time on the game page. */
export const LOAD_LIMIT = 8;

/**
 * Calls `load` for each item, at most `limit` at a time, in the order of the list, and returns one promise per item,
 * in that order. Each promise resolves to the item's outcome once its load has settled.
 */
export function startInOrder<I, T>(items: readonly I[], load: (item: I) => Promise<T>, limit = LOAD_LIMIT): Array<Promise<Settled<T>>> {
  const resolvers: Array<(s: Settled<T>) => void> = [];
  const out = items.map(() => new Promise<Settled<T>>((res) => { resolvers.push(res); }));
  let next = 0;
  const startNext = (): void => {
    if (next >= items.length) return;
    const i = next++;
    let p: Promise<T>;
    try {
      p = Promise.resolve(load(items[i]));
    } catch (error) {
      p = Promise.reject(error);
    }
    p.then(
      (value) => resolvers[i]({ ok: true, value }),
      (error) => resolvers[i]({ ok: false, error }),
    ).then(startNext);
  };
  for (let k = 0; k < Math.max(1, limit); k++) startNext();
  return out;
}
