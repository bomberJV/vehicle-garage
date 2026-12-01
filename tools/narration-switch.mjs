// Narration on or off in the garage: this is the switch.
//
// ON = false since 2026-11-30: Brandon turned the narration voice off everywhere for now.
// Off, each page keeps its narration script tag inside an HTML comment, so no speaker button
// appears and no narration script, recording or voice file is requested. The code, the
// recordings and the voice runtime stay in place for when narration returns.
//
//   node tools/narration-switch.mjs           make every page match ON
//   node tools/narration-switch.mjs --check   fail if a page does not (tests/narration-switch.test.mjs)
//
// Turning narration back on: set ON = true, run this script, and check that
// garage/voice/recordings.json still matches the garage's copy. The website keeps its own switch
// (brandon-studio tools/narration/switch.py), and turning narration on there also means
// re-recording its page banks; branch archive/narration-recordings-2026-11-30 holds the
// 2026-11-30 state of both repositories.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ON = false;

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TAG = String.raw`<script type="module" data-narration="[^"]*"[^>]*\bsrc="[^"]*narration\.js"></script>`;
const OFF_START = '<!-- Narration is off (tools/narration-switch.mjs): ', OFF_END = ' -->';
const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const COMMENTED = new RegExp(escape(OFF_START) + '(' + TAG + ')' + escape(OFF_END), 'g');
export const LIVE = new RegExp('(?<!' + escape(OFF_START) + ')' + TAG, 'g');

export function switched(text, on = ON) {
  return on ? text.replace(COMMENTED, (_, tag) => tag) : text.replace(LIVE, tag => OFF_START + tag + OFF_END);
}

export function pages() {
  const found = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules' || name.startsWith('.')) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (name.endsWith('.html')) {
        const text = readFileSync(path, 'utf8');
        if (new RegExp(TAG).test(text)) found.push([path, text]);
      }
    }
  })(ROOT);
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const wrong = [];
  const all = pages();
  for (const [path, text] of all) {
    const wanted = switched(text);
    if (wanted === text) continue;
    wrong.push(relative(ROOT, path));
    if (!check) writeFileSync(path, wanted);
  }
  const state = ON ? 'on' : 'off';
  if (check && wrong.length) {
    console.error(`Narration is ${state} in tools/narration-switch.mjs, but these pages differ:\n${wrong.join('\n')}`);
    process.exit(1);
  }
  console.log(check ? `Narration is ${state} on all ${all.length} pages that carry it.` : `Narration ${state}: ${wrong.length} of ${all.length} pages changed.`);
}
