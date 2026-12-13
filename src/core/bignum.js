// Big number helpers. Plain JavaScript doubles hold everything this game needs
// (values go up to about 1e300), so no BigInt or integer types are used.
// Short-scale names all the way to a centillion-ish (1e303): K, M, B ... Dc,
// UDc ... NoDc, Vg (vigintillion), UVg ... Tg, Qag ... Nog, then Ce.
const UNITS = ['', 'U', 'D', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No'];
const TENS = ['Dc', 'Vg', 'Tg', 'Qag', 'Qig', 'Sxg', 'Spg', 'Ocg', 'Nog'];
export const SUFFIXES = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', ...TENS.flatMap((t) => UNITS.map((u) => u + t)), 'Ce'];
const SUFFIX_POW = Object.fromEntries(SUFFIXES.map((s, i) => [s.toLowerCase(), i * 3]));

/** Parse "4.8K", "1UDc", "12" or a number into a number. */
export function parseBig(v) {
  if (typeof v === 'number') return v;
  const m = String(v).trim().replace(/,/g, '').match(/^(-?[\d.]+(?:e[+-]?\d+)?)\s*([a-z]*)$/i);
  if (!m) return NaN;
  const pow = SUFFIX_POW[m[2].toLowerCase()];
  if (pow === undefined) return NaN;
  return parseFloat(m[1] + 'e' + pow);
}

/** Format with a suffix and up to 3 significant digits: 999, 1.23K, 45.6M, 789B. */
export function formatBig(n) {
  if (!Number.isFinite(n)) return n > 0 ? '∞' : '-∞';
  const neg = n < 0;
  n = Math.abs(n);
  if (n < 1000) {
    const s = n >= 100 || Number.isInteger(n) ? Math.round(n).toString() : n >= 10 ? trim(n.toFixed(1)) : trim(n.toFixed(2));
    return (neg ? '-' : '') + s;
  }
  let idx = Math.floor(Math.log10(n) / 3);
  let scaled = n / 10 ** (idx * 3);
  // Rounding can push 999.6 up to 1000: move to the next suffix.
  if (Number(scaled.toPrecision(3)) >= 1000) { idx += 1; scaled = n / 10 ** (idx * 3); }
  if (idx >= SUFFIXES.length) {
    // Past the last name: keep counting in the last suffix.
    idx = SUFFIXES.length - 1; scaled = n / 10 ** (idx * 3);
    return (neg ? '-' : '') + Math.round(scaled).toLocaleString('en-US') + SUFFIXES[idx];
  }
  const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return (neg ? '-' : '') + trim(scaled.toFixed(digits)) + SUFFIXES[idx];
}

function trim(s) {
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** "×12", "×4.8K" */
export const formatMult = (n) => '×' + formatBig(n);
