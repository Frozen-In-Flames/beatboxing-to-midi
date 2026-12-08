// Assertions from the published measured numbers, plus a live run of
// the shipped pipeline on the owner's labeled clips.
//
// The published record (docs/training-avp.md) reports, for the
// shipped AVP model:
//   * participant-held-out evaluation (unseen voices): overall
//     accuracy 60.3%, kick recall 76.0%, snare recall 41.7%,
//     hat recall 61.2%;
//   * shipped-code improvisation benchmark: onset recall 0.9941 in
//     every configuration; the new real model at kick precision
//     0.82 / recall 0.81 and hat precision 0.60 / recall 0.80
//     (computed from the recorded confusion matrix).
// The confusion matrices behind those numbers are committed as
// fixtures (tests/fixtures/, with provenance) and the metrics are
// recomputed here, so the published numbers are asserted, not
// quoted. The live tests then run the shipped code and model on
// the owner's labeled dataset clips and assert the measured
// behavior: the clip's own class dominates for kick and hat, and
// snare, the published weak class, clears its measured floor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { analyze } from '../src/dsp.js';
import { classify, setModel } from '../src/classify.js';

const held = JSON.parse(fs.readFileSync(new URL('./fixtures/heldout-confusion.json', import.meta.url)));
const bench = JSON.parse(fs.readFileSync(new URL('./fixtures/shipped-code-benchmark.json', import.meta.url)));

function pr(conf, cls) {
  const tp = conf[cls]?.[cls] || 0;
  const fn = Object.values(conf[cls] || {}).reduce((a, b) => a + b, 0) - tp;
  const fp = Object.entries(conf).reduce((a, [t, preds]) => a + (t === cls ? 0 : (preds[cls] || 0)), 0);
  return { precision: tp / (tp + fp), recall: tp / (tp + fn) };
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

test('held-out evaluation reproduces the published numbers', () => {
  const conf = held.confusion_rows_truth;
  const total = Object.values(conf).reduce((a, row) => a + Object.values(row).reduce((x, y) => x + y, 0), 0);
  const correct = Object.keys(conf).reduce((a, c) => a + (conf[c][c] || 0), 0);
  assert.equal(total, held.n);
  assert.ok(near(correct / total * 100, held.published.overall_accuracy_pct, 0.15),
    `overall ${correct / total * 100}`);
  assert.ok(near(pr(conf, 'kick').recall * 100, held.published.kick_recall_pct, 0.15));
  assert.ok(near(pr(conf, 'snare').recall * 100, held.published.snare_recall_pct, 0.15));
  assert.ok(near(pr(conf, 'hat').recall * 100, held.published.hat_recall_pct, 0.15));
});

test('shipped-code benchmark: onset recall and per-class precision/recall', () => {
  for (const cfg of bench.configs)
    assert.ok(near(cfg.detRecall, 0.9941, 0.0005), `${cfg.config} detRecall ${cfg.detRecall}`);
  const real = bench.configs.find(c => c.config.startsWith('NEW real model'));
  const kick = pr(real.conf, 'kick'), hat = pr(real.conf, 'hat');
  assert.ok(near(kick.precision, 0.82, 0.01), `kick P ${kick.precision}`);
  assert.ok(near(kick.recall, 0.81, 0.01), `kick R ${kick.recall}`);
  assert.ok(near(hat.precision, 0.60, 0.01), `hat P ${hat.precision}`);
  assert.ok(near(hat.recall, 0.80, 0.01), `hat R ${hat.recall}`);
});

function readWav(p) {
  const b = fs.readFileSync(p);
  let o = 12, x = null, sr = 44100, ch = 1;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4);
    if (id === 'fmt ') { sr = b.readUInt32LE(o + 12); ch = b.readUInt16LE(o + 10); }
    if (id === 'data') {
      const m = Math.floor(Math.min(n, b.length - o - 8) / (2 * ch));
      x = new Float32Array(m);
      for (let i = 0; i < m; i++) x[i] = b.readInt16LE(o + 8 + i * 2 * ch) / 32768;
    }
    o += 8 + n + (n & 1);
  }
  const pk = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  return { x: Float32Array.from(x, v => v / pk), sr };
}

setModel('avp', JSON.parse(fs.readFileSync(new URL('../model/model.json', import.meta.url))));
const labelCounts = file => {
  const { x, sr } = readWav(new URL(`../dataset/${file}`, import.meta.url));
  const counts = {};
  analyze(x, sr, 1).forEach(e => {
    const l = classify(e.f, []);
    counts[l] = (counts[l] || 0) + 1;
  });
  return counts;
};

test('live: kicks clip is dominated by kick', () => {
  const c = labelCounts('kicks-120bpm.wav');
  assert.ok(c.kick >= 100, JSON.stringify(c));
  assert.ok(c.kick > (c.hat || 0) && c.kick > (c.snare || 0));
});

test('live: closed hi-hats clip is dominated by hat', () => {
  const c = labelCounts('closed-hi-hats-120bpm.wav');
  assert.ok(c.hat >= 90, JSON.stringify(c));
  assert.ok(c.hat > (c.snare || 0) && c.hat > (c.kick || 0));
});

test('live: snare clip clears its measured floor (snare is the weak class)', () => {
  const c = labelCounts('snare-subtypes-120bpm.wav');
  assert.ok((c.snare || 0) >= 40, JSON.stringify(c));
});
