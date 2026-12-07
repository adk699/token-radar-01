// token launch radar entry point: read the sealed snapshot, write board.json, data.js, the dashboard,
// the screenshots and the make.fun dossier. Node standard library only; no packages and no network.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf('--' + name);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith('--' + name + '='));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write('token radar: no snapshot at ' + inputFile + '; pass --input <snapshot.json|directory>\n');
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write('token radar: the board failed its checks: ' + issue + '\n');
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), JSON.stringify({ rows: board }) + '\n');
writeFileSync(join(out, 'data.js'), dataScript(radar));

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    names.push(name);
  }
  return names;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length > SCREENSHOT_CAPS.max) {
  process.stderr.write('token radar: ' + shots.length + ' screenshots exceed the ' + SCREENSHOT_CAPS.max + ' the dossier allows\n');
  process.exit(1);
}
let dossierState = 'not written';
if (shots.length >= 3) {
  for (const name of shots) {
    if (!IMAGE_NAME.test(name)) {
      process.stderr.write('token radar: bad screenshot name ' + name + '\n');
      process.exit(1);
    }
  }
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, {
    text_max_bytes: TEXT_MAX_BYTES,
    screenshots: SCREENSHOT_CAPS,
    dashboard: { max_files: 400, max_bytes: 4194304 },
  }));
  dossierState = 'written';
} else {
  process.stderr.write('token radar: ' + shots.length + ' screenshots found; board and page written, dossier waits for 3 images\n');
}

process.stdout.write(
  'token radar: ' + snapshot.protocols.length + ' protocols, ' + snapshot.watchlist.length + ' watchlist slugs, ' + board.length + ' rows (' + radar.early_size + ' early)\n' +
  'token radar: wrote ' + join(out, 'board.json') + ', ' + join(out, 'data.js') + ', ' + join(out, 'dashboard') + ' (3 files), ' + join(out, 'screenshots') + ' (' + shots.length + ' images), dossier ' + dossierState + '\n',
);
