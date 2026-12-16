// Pure helpers for the case-study build: escaping, number formatting, and the
// strip plots that show every run instead of only the median. Unit-tested.

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const ms = (v) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(2)} s` : `${Math.round(v)} ms`);
export const fmt = {
  score: (v) => String(Math.round(v)),
  fcpMs: ms, lcpMs: ms, siMs: ms, observedLcpMs: ms,
  tbtMs: (v) => `${Math.round(v)} ms`,
  cls: (v) => v.toFixed(3), observedCls: (v) => v.toFixed(3),
  totalKiB: (v) => `${Math.round(v)} KiB`, imageKiB: (v) => `${Math.round(v)} KiB`,
  requests: (v) => String(Math.round(v)),
};

// Signed difference in the metric's own unit, with a real minus sign.
export function signed(metric, d) {
  const f = fmt[metric] || ((v) => String(v));
  if (d === 0) return f(0);
  return `${d > 0 ? '+' : '−'}${f(Math.abs(d))}`;
}

export function formatP(p) {
  if (p === null || p === undefined) return 'n/a';
  if (p < 0.001) return '< 0.001';
  return p.toFixed(3);
}

// "Nice" ticks (1, 2, 5 x 10^k) covering [lo, hi].
export function ticks(lo, hi, count = 4) {
  if (!(hi > lo)) return [lo];
  const raw = (hi - lo) / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw);
  const out = [];
  const decimals = Math.min(100, Math.max(0, 2 - Math.floor(Math.log10(step))));
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(Number(v.toFixed(decimals)));
  return out;
}

// One horizontal lane per variant: every run as a dot, the median as a tick, an optional
// dashed reference line (a Web Vitals threshold). Plain HTML positioned in percent, so marks
// and labels keep their real size at any width. Dots carry a title for hover; the
// container carries the accessible summary and the per-run table is the text view.
export function stripPlot({ id, metric, label, before, after, ref }) {
  const all = [...before, ...after];
  let lo = Math.min(...all), hi = Math.max(...all);
  if (ref && ref.include) { lo = Math.min(lo, ref.value); hi = Math.max(hi, ref.value); }
  const span = hi - lo || Math.abs(hi) * 0.02 || 0.01;
  lo -= span * 0.06; hi += span * 0.06;
  const x = (v) => (((v - lo) / (hi - lo)) * 100).toFixed(2);
  const f = fmt[metric] || String;
  const median = (v) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const rows = [['before', before], ['after', after]];
  const lanes = rows.map(([v, vals]) => {
    const dots = vals.map((val, i) => {
      const dy = ((i * 7) % 5) - 2; // deterministic jitter so identical runs show as a cluster
      return `<span class="dot ${v}" style="left:${x(val)}%;--dy:${dy}" title="${v === 'before' ? 'Before' : 'After'}, run ${i + 1}: ${esc(f(val))}"></span>`;
    }).join('');
    return `<div class="lane"><span class="lane-label"><i class="key ${v}"></i>${v === 'before' ? 'Before' : 'After'}</span><div class="lane-track">${dots}<span class="median" style="left:${x(median(vals))}%" title="${v === 'before' ? 'Before' : 'After'} median ${esc(f(median(vals)))}"></span></div></div>`;
  }).join('');
  const tickMarks = ticks(lo, hi).filter((t) => t >= lo && t <= hi).map((t) => `<span style="left:${x(t)}%">${esc(f(t))}</span>`).join('');
  const refLine = ref ? `<div class="ref-layer"><span class="ref${x(ref.value) > 55 ? ' flip' : ''}" style="left:${x(ref.value)}%"><span>${esc(ref.label)}</span></span></div>` : '';
  const desc = rows.map(([v, vals]) => `${v} median ${f(median(vals))}, ${vals.length} runs from ${f(Math.min(...vals))} to ${f(Math.max(...vals))}`).join('; ');
  return `<div class="strip" id="${esc(id)}" role="img" aria-label="${esc(`${label}: ${desc}`)}"><div class="strip-plot">${refLine}${lanes}</div><div class="strip-axis" aria-hidden="true">${tickMarks}</div></div>`;
}
