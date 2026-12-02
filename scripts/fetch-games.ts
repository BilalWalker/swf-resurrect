// Edge: fetches the game samples that are not committed (FETCHED_GAME_SOURCES) into .work/samples/<name>/test.swf.
// Each download is checked against its pinned SHA-256. A failure only skips that sample, with a warning, and the
// exit code stays 0, so an image build never fails because the Internet Archive is slow or down.
import { pathToFileURL } from 'node:url';
import { FETCHED_GAME_SOURCES, fetchSample, type FetchDeps } from '../src/samples/fetchedSample';
import { realDeps } from './fetch-static-text';

export async function fetchGames(deps: FetchDeps): Promise<{ ok: string[]; skipped: string[] }> {
  const ok: string[] = [];
  const skipped: string[] = [];
  for (const source of FETCHED_GAME_SOURCES) {
    let outcome: string;
    try {
      outcome = await fetchSample(deps, source, {});
    } catch (e) {
      outcome = e instanceof Error ? e.message : String(e);
    }
    if (outcome === 'fetched' || outcome === 'already-present') ok.push(source.name);
    else {
      skipped.push(source.name);
      deps.err(`warning: sample ${source.name} skipped (${outcome})`);
    }
  }
  deps.out(`fetch:games: ${ok.length} ready, ${skipped.length} skipped`);
  return { ok, skipped };
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  fetchGames(realDeps).then(
    () => {
      process.exitCode = 0;
    },
    (e) => {
      console.error(e instanceof Error ? e.message : String(e));
      process.exitCode = 0;
    },
  );
}
