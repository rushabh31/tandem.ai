// The frontend's pure parser module (web/parse.js, which imports web/dates.js) is reused on the server:
// parseQuick is the non-AI quick-add parser and rruleLabel names repeat rules exactly as the UI does.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function loadShared(webDir) {
  const file = join(webDir, 'parse.js');
  if (!existsSync(file)) throw new Error(`Cannot find ${file}. Set WEB_DIR to the folder holding the frontend.`);
  const mod = await import(pathToFileURL(file).href);
  for (const name of ['parseQuick', 'rruleLabel']) {
    if (typeof mod[name] !== 'function') throw new Error(`web/parse.js does not export ${name}`);
  }
  return { parseQuick: mod.parseQuick, rruleLabel: mod.rruleLabel };
}
