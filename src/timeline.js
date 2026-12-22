// Event timeline model and rendering. Confidence is shown as measured by the
// classifier path that produced the label; it is not a calibrated probability
// for heuristic or calibration votes, so the UI labels it "confidence".
export function buildTimeline(hits = [], voiced = [], startAt = 0) {
  const rows = [
    ...hits.map(h => ({
      time: Math.max(0, h.t - startAt), dur: h.f?.dur ?? 0.1, label: h.label,
      confidence: h.confidence ?? null, alternatives: h.alternatives || [], source: h.source || 'classifier',
    })),
    ...voiced.map(n => ({
      time: Math.max(0, n.t - startAt), dur: n.dur ?? 0.1, label: n.label,
      confidence: n.confidence ?? null, alternatives: [], source: n.source || 'pitch tracker',
    })),
  ].sort((a, b) => a.time - b.time || a.label.localeCompare(b.label));
  return rows;
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function timelineHtml(rows) {
  if (!rows.length) return '<p><small>No events to show yet.</small></p>';
  const end = Math.max(...rows.map(r => r.time + r.dur), 0.1);
  const bars = rows.map(r => {
    const left = (r.time / end) * 100, width = Math.max(0.7, (r.dur / end) * 100);
    const conf = r.confidence == null ? 'confidence n/a' : Math.round(r.confidence * 100) + '% confidence';
    return `<span class="tl-event${r.confidence != null && r.confidence < 0.5 ? ' tl-low' : ''}" style="left:${left.toFixed(2)}%;width:${width.toFixed(2)}%" title="${esc(r.label)} at ${r.time.toFixed(2)}s, ${conf}"></span>`;
  }).join('');
  const list = rows.map(r => {
    const conf = r.confidence == null ? 'n/a' : Math.round(r.confidence * 100) + '%';
    const alt = r.alternatives?.length ? `; next: ${r.alternatives.map(a => `${esc(a.label)} ${Math.round(a.confidence * 100)}%`).join(', ')}` : '';
    return `<li><strong>${r.time.toFixed(2)}s</strong> ${esc(r.label)} · ${conf} confidence · ${esc(r.source)}${alt}</li>`;
  }).join('');
  return `<div class="tl-track" aria-hidden="true">${bars}</div><ol class="tl-list">${list}</ol>`;
}

export function renderTimeline(container, rows) {
  container.innerHTML = '<h3>Event timeline</h3>' + timelineHtml(rows);
}
