export function median(values) {
  const v = values.filter((x) => typeof x === 'number' && !Number.isNaN(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

// Relative change from before to after, in percent (negative = smaller/faster).
export function pctChange(before, after) {
  if (before === null || after === null || before === 0) return null;
  return +(((after - before) / before) * 100).toFixed(1);
}

// Settings that must match for a fair before/after comparison.
export function conditionKey(lhr) {
  const s = lhr.configSettings;
  return JSON.stringify({
    lighthouse: lhr.lighthouseVersion, formFactor: s.formFactor, screen: s.screenEmulation,
    method: s.throttlingMethod, throttling: s.throttling, ua: lhr.environment?.networkUserAgent,
    url: lhr.requestedUrl,
  });
}
