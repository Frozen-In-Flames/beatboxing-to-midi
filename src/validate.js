// Structural validation for exported Standard MIDI Files. This checks the
// bytes that are about to be downloaded, not just the in-memory track plan.
export function validateMidi(bytes) {
  const failures = [], u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let o = 0;
  const id = () => { const s = String.fromCharCode(...u8.slice(o, o + 4)); o += 4; return s; };
  const u32 = () => { const v = u8[o] * 2 ** 24 + u8[o + 1] * 2 ** 16 + u8[o + 2] * 2 ** 8 + u8[o + 3]; o += 4; return v; };
  const u16 = () => { const v = u8[o] * 256 + u8[o + 1]; o += 2; return v; };
  try {
    if (id() !== 'MThd') failures.push('missing MThd header');
    const hlen = u32(), format = u16(), ntrk = u16(), division = u16(); o += hlen - 6;
    if (format !== 1) failures.push(`format ${format}, want 1`);
    if (division !== 480) failures.push(`division ${division}, want 480`);
    const tracks = [];
    for (let t = 0; t < ntrk; t++) {
      if (id() !== 'MTrk') { failures.push(`track ${t} missing MTrk`); break; }
      const len = u32(), end = o + len;
      let tick = 0, status = 0, name = '', notes = 0; const channels = new Set();
      const vlq = () => { let v = 0, b; do { b = u8[o++]; v = v * 128 + (b & 127); } while (b & 128); return v; };
      while (o < end) {
        tick += vlq(); const b = u8[o];
        if (b === 0xff) {
          o++; const type = u8[o++], n = vlq(), data = u8.slice(o, o + n); o += n; status = 0;
          if (type === 0x03 && tick === 0) name = String.fromCharCode(...data);
        } else if (b === 0xf0 || b === 0xf7) { o++; o += vlq(); status = 0; }
        else {
          if (b & 0x80) { status = b; o++; }
          const hi = status & 0xf0, channel = status & 0x0f, d1 = u8[o++];
          const d2 = (hi === 0xc0 || hi === 0xd0) ? 0 : u8[o++];
          if (hi === 0x90 && d2 > 0) { notes++; channels.add(channel); if (d1 > 127 || d2 > 127) failures.push(`track ${t} note value out of range`); }
        }
      }
      o = end;
      if (!name) failures.push(`track ${t} has no name at tick 0`);
      tracks.push({ name, notes, channels: [...channels] });
    }
    if (tracks[0]?.name !== 'Tempo') failures.push('conductor track is not named Tempo');
    return { ok: failures.length === 0, failures, format, division, tracks };
  } catch (error) {
    return { ok: false, failures: [...failures, error.message], tracks: [] };
  }
}
