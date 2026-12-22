import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../src/dsp.js';
import { classifyDetailed, isShoutLike } from '../src/classify.js';
import { buildMidi } from '../src/midi.js';
import { buildTimeline, timelineHtml } from '../src/timeline.js';
import { validateMidi } from '../src/validate.js';
import { contractFailures } from '../tools/headless.mjs';

const feature = over => ({ cent: 0.2, low: 0.1, high: 0.2, zcr: 0.1, clarity: 0.1, pitch: 0, dur: 0.08, rms: 0.8, ...over });

test('shout/SFX is separated from short snare and hat bursts', () => {
  const shout = feature({ cent: 0.28, high: 0.42, clarity: 0.48, pitch: 180, dur: 0.36 });
  const snare = feature({ cent: 0.28, high: 0.2, clarity: 0.08, pitch: 0, dur: 0.09 });
  const hat = feature({ cent: 0.65, high: 0.72, clarity: 0.04, pitch: 0, dur: 0.05 });
  assert.equal(isShoutLike(shout), true);
  assert.equal(classifyDetailed(shout, []).label, 'sfx');
  assert.equal(classifyDetailed(snare, []).label, 'snare');
  assert.equal(classifyDetailed(hat, []).label, 'hat');
  for (const f of [shout, snare, hat]) {
    const r = classifyDetailed(f, []);
    assert.ok(r.confidence >= 0 && r.confidence <= 1);
    assert.ok(r.source);
  }
});

function syntheticBackingPlusLive() {
  const sr = 22050, x = new Float32Array(sr * 2);
  let seed = 123456789;
  const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 31 - 1; };
  const add = (start, dur, fn) => {
    for (let i = 0; i < dur * sr; i++) {
      const t = i / sr, at = Math.round(start * sr) + i;
      if (at < x.length) x[at] += fn(t) * Math.min(1, t / 0.005) * Math.exp(-t * 3);
    }
  };
  // Backing layer: four low thumps. Live layer: snare-like noise, a sustained
  // harmonic shout, and a short bright hat-like burst. Synthetic only.
  for (const t of [0.1, 0.6, 1.1, 1.6]) add(t, 0.18, s => 0.55 * Math.sin(2 * Math.PI * 62 * s) * Math.exp(-s * 18));
  add(0.35, 0.09, () => 0.5 * noise());
  add(0.85, 0.38, s => 0.34 * Math.sin(2 * Math.PI * 180 * s) + 0.18 * Math.sin(2 * Math.PI * 360 * s) + 0.08 * Math.sin(2 * Math.PI * 540 * s));
  add(1.38, 0.05, s => 0.35 * Math.sign(Math.sin(2 * Math.PI * 7000 * s)) * (0.5 + 0.5 * noise()));
  const peak = Math.max(...x.map(Math.abs));
  return { x: x.map(v => v / peak), sr };
}

test('synthetic backing track plus live layer produces timeline events and valid export', () => {
  const { x, sr } = syntheticBackingPlusLive();
  const hits = analyze(x, sr, 1).map(e => ({ ...e, ...classifyDetailed(e.f, []) }));
  assert.ok(hits.length >= 4, `expected backing/live events, got ${hits.length}`);
  assert.ok(hits.every(h => h.confidence >= 0 && h.confidence <= 1));
  const rows = buildTimeline(hits, [{ t: 0.85, dur: 0.38, label: 'hum', confidence: 0.8, source: 'pitch tracker' }], hits[0].t);
  assert.deepEqual(rows.map(r => r.time), [...rows.map(r => r.time)].sort((a, b) => a - b));
  assert.match(timelineHtml(rows), /confidence/);
  const tracks = [...new Set(hits.map(h => h.label))].map(label => ({
    name: label === 'bass' || label === 'hum' ? label : label,
    channel: label === 'bass' ? 0 : label === 'hum' ? 1 : 9,
    notes: hits.filter(h => h.label === label).map(h => ({
      time: h.t - hits[0].t, dur: 0.1,
      note: label === 'kick' ? 36 : label === 'snare' ? 38 : label === 'hat' ? 42 : label === 'bass' ? 36 : label === 'hum' ? 60 : 39,
      vel: 100,
    })),
  }));
  const bytes = buildMidi(tracks, 120);
  const validation = validateMidi(bytes);
  assert.equal(validation.ok, true, validation.failures.join('; '));
  assert.equal(validation.tracks[0].name, 'Tempo');
  assert.deepEqual(contractFailures(bytes).failures, []);
});

test('export validation rejects corrupt bytes and page exposes timeline', () => {
  assert.equal(validateMidi(new Uint8Array([1, 2, 3])).ok, false);
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="timeline"/);
  const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
  assert.match(app, /renderTimeline/);
  assert.match(app, /validateMidi/);
});
