// Recorded operational run generator: converts one real recording
// through the shipped headless path (tools/headless.mjs) and writes
// the MIDI outputs plus a transcript. Usage:
//   node demo/record-run.mjs <input.wav> <out-dir>
import fs from 'node:fs';
import path from 'node:path';
import { loadClip, loadDefaultModel, convert, contractFailures } from '../tools/headless.mjs';

const [input, outDir] = process.argv.slice(2);
if (!input || !outDir) {
  console.error('usage: node demo/record-run.mjs <input.wav> <out-dir>');
  process.exit(2);
}
loadDefaultModel(new URL('../', import.meta.url));
const clip = loadClip(input);
const { events, bpm, midi, perClass } = convert(clip);
const counts = {};
events.forEach(e => (counts[e.label] = (counts[e.label] || 0) + 1));
fs.mkdirSync(outDir, { recursive: true });
const lines = [];
lines.push(`Input: ${path.basename(input)} (${(clip.x.length / clip.sr).toFixed(1)} s at ${clip.sr} Hz, peak-normalized, 0.2 s ingest pad)`);
lines.push(`Found ${events.length} sounds: ` +
  Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', '));
lines.push(`Estimated tempo: ${bpm} BPM`);
fs.writeFileSync(path.join(outDir, 'master.mid'), midi);
lines.push(`master.mid: ${midi.length} bytes, fif-smf-1 contract failures: ${contractFailures(midi).failures.length}`);
for (const [name, bytes] of perClass) {
  fs.writeFileSync(path.join(outDir, `${name}.mid`), bytes);
  lines.push(`${name}.mid: ${bytes.length} bytes, contract failures: ${contractFailures(bytes).failures.length}`);
}
console.log(lines.join('\n'));
