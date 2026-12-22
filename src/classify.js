// Event classifier: rule-based fallback, upgraded to k-NN once the user records calibration samples.
import { forward } from './model.js';

// Two built-in models ship side by side, and the page lets the user pick which one is active.
// 'avp' (model/model.json) is the general model, trained on 25 voices from the AVP dataset.
// 'aries' (model/model-aries.json) is the personal model, trained only on the creator's own
// voice recordings; its training audio ships in dataset/ with PROVENANCE.md. The general
// model stays the default because the personal model is measurably worse on other voices
// (see README). Calibration, when present, overrides either built-in model.
const registry = {};
let activeName = 'avp';
export let model = null;
export function setModel(name, m) {
  registry[name] = m;
  if (name === activeName) model = m;
}
export function selectModel(name) {
  if (registry[name]) { activeName = name; model = registry[name]; }
  return activeName;
}
export const activeModelName = () => activeName;
export const CLASSES = ['kick', 'snare', 'hat', 'bass', 'hum', 'sfx'];
export const vec = f => [f.cent, f.low, f.high, f.zcr, f.clarity, f.dur];

export function heuristic(f) {
  if (f.clarity > 0.6 && f.pitch && f.dur >= 0.2) return f.pitch < 130 ? 'bass' : 'hum';
  if (f.low > 0.5) return 'kick';
  if (f.dur >= 0.28 && f.clarity >= 0.35 && f.pitch > 0) return 'sfx';
  if (f.high > 0.35) return 'hat';
  if (f.cent > 0.15) return 'snare';
  return 'sfx';
}

// cal: [{ label, f }].
export function classify(f, cal) { return classifyDetailed(f, cal).label; }


// A sustained, pitched, harmonically clear event is a shout/SFX candidate,
// not a short snare or hat burst, even when its broadband energy resembles
// one. Calibration labels are not overridden: the user's own samples win.
export const isShoutLike = f => f.dur >= 0.28 && f.clarity >= 0.35 && f.pitch > 0;

function heuristicDetailed(f) {
  const label = heuristic(f);
  const margin = label === 'kick' ? f.low - 0.5
    : label === 'hat' ? f.high - 0.35
    : label === 'snare' ? f.cent - 0.15
    : label === 'sfx' ? 0.15 - f.cent
    : Math.min(f.clarity - 0.6, f.dur - 0.2);
  return { label, confidence: Math.max(0.45, Math.min(0.85, 0.58 + margin)), alternatives: [], source: 'rules' };
}

export function classifyDetailed(f, cal = []) {
  let result;
  if (cal.length < 3 || new Set(cal.map(c => c.label)).size < 2) {
    if (model) {
      const { p } = forward(model, vec(f));
      const ranked = model.labels.map((label, i) => ({ label, confidence: p[i] })).sort((a, b) => b.confidence - a.confidence);
      result = { label: ranked[0].label, confidence: ranked[0].confidence, alternatives: ranked.slice(1, 3), source: 'built-in model' };
    } else result = heuristicDetailed(f);
    if (isShoutLike(f) && (result.label === 'snare' || result.label === 'hat')) {
      result = {
        label: 'sfx', confidence: Math.max(0.55, Math.min(0.75, result.confidence)),
        alternatives: [{ label: result.label, confidence: result.confidence }, ...result.alternatives].slice(0, 2),
        source: result.source + ' + shout/SFX guard',
      };
    }
    return result;
  }
  const V = cal.map(c => vec(c.f)), n = V.length, q = vec(f);
  const mu = q.map((_, j) => V.reduce((a, v) => a + v[j], 0) / n);
  const sd = mu.map((m, j) => Math.sqrt(V.reduce((a, v) => a + (v[j] - m) ** 2, 0) / n) || 1);
  const votes = {};
  V.map((v, i) => [Math.sqrt(v.reduce((a, x, j) => a + ((x - q[j]) / sd[j]) ** 2, 0)), cal[i].label])
    .sort((a, b) => a[0] - b[0]).slice(0, Math.min(3, n))
    .forEach(([d, l]) => (votes[l] = (votes[l] || 0) + 1 / (d + 1e-6)));
  const total = Object.values(votes).reduce((a, v) => a + v, 0);
  const ranked = Object.entries(votes).map(([label, vote]) => ({ label, confidence: vote / total }))
    .sort((a, b) => b.confidence - a.confidence);
  return { label: ranked[0].label, confidence: ranked[0].confidence, alternatives: ranked.slice(1, 3), source: 'calibration' };
}
