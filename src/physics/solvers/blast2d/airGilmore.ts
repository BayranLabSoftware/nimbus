/**
 * Real air above the NASA RP-1181 fit: Gilmore 1967's equilibrium air (DASA
 * 1917-1, Tables 102 and 105, 10 000–1 000 000 K, log density ratio −7 … +1;
 * `airEosGilmore.json`), rules 1356, 1361–1372 of
 * `../../validation/blastSolverRules.ts`.
 *
 * On his grid — columns Y = c + log₁₀(1.2923·10⁻³ g/cm³ / ρ₀), rows x = ln T —
 * along x, below 50 000 K the quintic Hermite interpolant with
 * shape-preserving slopes and averaged second derivatives, C² (rules 1363,
 * 1372), from 50 000 K the shape-preserving cubic, C¹ (rule 1373), of a =
 * ln(PV/RT) and ζ = ln(E/RT) + x through each column's rows (the isolated
 * unread cells filled, rule 1374), across the columns the not-a-knot cubic
 * spline. Then Z =
 * ζ/ln 10 + log₁₀((R/M)/(R_air·T₀)), γ̃ − 1 = (PV/RT)/(E/RT), and at a
 * (Y, Z) the row's x by Newton on Z kept inside [ln 10⁴, ln 10⁶]. Above 1 000 000 K and above his densest column, φ = ln(γ̃ − 1)
 * continued with its slope let down over 0.05 by J(s) = s − s³ + s⁴/2 (rule
 * 1337 (b)'s device), and below his thinnest column likewise (rule 1364).
 */

import data from './airEosGilmore.json';
import rp from './airEosRp1181.json';

const LN10 = Math.log(10);
const R_AIR_T0 = rp.reference.R * rp.reference.T0;
const R_OVER_M = data.reference.R_J_per_mol_K / data.reference.M_kg_per_mol;
const RHO0 = rp.reference.p0 / R_AIR_T0;
/** Z = (b + x)/ln 10 + Z_SHIFT. */
const Z_SHIFT = Math.log10(R_OVER_M / R_AIR_T0);
const Y_SHIFT = Math.log10((data.reference.rho_g_per_cm3 * 1e3) / RHO0);
/** The let-down's width (rule 1337 (b)). */
const DELTA = 0.05;

/** A not-a-knot cubic spline's second derivatives as a linear map of the
 *  values: M = K·y, K dense (n ≤ 49). */
function notAKnot(x: readonly number[]): Float64Array {
  const n = x.length;
  const h = Array.from({ length: n - 1 }, (_, i) => (x[i + 1] ?? 0) - (x[i] ?? 0));
  const A = Array.from({ length: n }, () => new Float64Array(n));
  const B = Array.from({ length: n }, () => new Float64Array(n));
  const h0 = h[0] ?? 1;
  const h1 = h[1] ?? 1;
  const r0 = A[0] as Float64Array;
  r0[0] = h1;
  r0[1] = -(h0 + h1);
  r0[2] = h0;
  for (let i = 1; i < n - 1; i++) {
    const a = h[i - 1] ?? 1;
    const c = h[i] ?? 1;
    const r = A[i] as Float64Array;
    const q = B[i] as Float64Array;
    r[i - 1] = a;
    r[i] = 2 * (a + c);
    r[i + 1] = c;
    q[i - 1] = 6 / a;
    q[i] = -6 / a - 6 / c;
    q[i + 1] = 6 / c;
  }
  const hm = h[n - 2] ?? 1;
  const hl = h[n - 3] ?? 1;
  const rn = A[n - 1] as Float64Array;
  rn[n - 3] = hm;
  rn[n - 2] = -(hl + hm);
  rn[n - 1] = hl;
  // K = A⁻¹B by Gauss–Jordan with partial pivoting.
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++)
      if (Math.abs(A[r]?.[col] ?? 0) > Math.abs(A[piv]?.[col] ?? 0)) piv = r;
    const swapA = A[col];
    const swapB = B[col];
    A[col] = A[piv] ?? new Float64Array(n);
    B[col] = B[piv] ?? new Float64Array(n);
    if (swapA !== undefined) A[piv] = swapA;
    if (swapB !== undefined) B[piv] = swapB;
    const ra = A[col] as Float64Array;
    const rb = B[col] as Float64Array;
    const p = ra[col] ?? 1;
    for (let k = 0; k < n; k++) {
      ra[k] = (ra[k] ?? 0) / p;
      rb[k] = (rb[k] ?? 0) / p;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const qa = A[r] as Float64Array;
      const qb = B[r] as Float64Array;
      const f = qa[col] ?? 0;
      if (f === 0) continue;
      for (let k = 0; k < n; k++) {
        qa[k] = (qa[k] ?? 0) - f * (ra[k] ?? 0);
        qb[k] = (qb[k] ?? 0) - f * (rb[k] ?? 0);
      }
    }
  }
  const K = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) K[i * n + k] = B[i]?.[k] ?? 0;
  return K;
}

/** The interval of x holding t (the end intervals extended). */
function interval(x: readonly number[], t: number): number {
  let lo = 0;
  let hi = x.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((x[mid] ?? 0) <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** A spline's value and slope at t from its values y and second
 *  derivatives m. */
function evalSpline(
  x: readonly number[],
  y: ArrayLike<number>,
  m: ArrayLike<number>,
  t: number
): [number, number] {
  const k = interval(x, t);
  const h = (x[k + 1] ?? 0) - (x[k] ?? 0);
  const u = t - (x[k] ?? 0);
  const yk = y[k] ?? 0;
  const mk = m[k] ?? 0;
  const mk1 = m[k + 1] ?? 0;
  const b = ((y[k + 1] ?? 0) - yk) / h - (h * (2 * mk + mk1)) / 6;
  const c3 = (mk1 - mk) / (6 * h);
  return [yk + u * (b + u * (0.5 * mk + u * c3)), b + u * (mk + 3 * u * c3)];
}

function times(K: Float64Array, y: ArrayLike<number>, out: Float64Array): Float64Array {
  const n = out.length;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let k = 0; k < n; k++) s += (K[i * n + k] ?? 0) * (y[k] ?? 0);
    out[i] = s;
  }
  return out;
}

const XS = data.temperatures.map((t) => Math.log(t));
const YS = data.columns.map((c) => c + Y_SHIFT);
const NX = XS.length;
const NY = YS.length;
/** His data's range: x from ln 10⁴ to ln 10⁶, Y over his columns. */
export const GILMORE_X_TOP = XS[NX - 1] ?? NaN;
export const GILMORE_Y_MIN = YS[0] ?? NaN;
export const GILMORE_Y_MAX = YS[NY - 1] ?? NaN;

/** Rule 1363 (c): Fritsch–Carlson slopes (the weighted harmonic mean); the
 *  ends the end interval's secant (rule 1364 (c)). */
function pchipSlopes(x: readonly number[], y: readonly number[]): Float64Array {
  const n = x.length;
  const d = new Float64Array(n);
  const h = Array.from({ length: n - 1 }, (_, k) => (x[k + 1] ?? 0) - (x[k] ?? 0));
  const del = h.map((hk, k) => ((y[k + 1] ?? 0) - (y[k] ?? 0)) / hk);
  if (n === 2) {
    d[0] = del[0] ?? 0;
    d[1] = del[0] ?? 0;
    return d;
  }
  for (let k = 1; k < n - 1; k++) {
    const a = del[k - 1] ?? 0;
    const b = del[k] ?? 0;
    if (a * b <= 0) continue;
    const w1 = 2 * (h[k] ?? 0) + (h[k - 1] ?? 0);
    const w2 = (h[k] ?? 0) + 2 * (h[k - 1] ?? 0);
    d[k] = (w1 + w2) / (w1 / a + w2 / b);
  }
  // Rule 1364 (c): the ends take the end interval's secant.
  d[0] = del[0] ?? 0;
  d[n - 1] = del[n - 2] ?? 0;
  return d;
}

/** Rule 1375: below 50 000 K each interior row's slope is the parabola's
 *  through it and its two neighbours (second order on unequal rows), held
 *  by Hyman's filter to [0, 3·min|δ|] of the data's sign (0 at an extremum);
 *  from 50 000 K up, and at the ends, rule 1363's (1364's) slopes. */
function denseSlopes(x: readonly number[], y: readonly number[]): Float64Array {
  const d = pchipSlopes(x, y);
  const n = x.length;
  for (let k = 1; k < n - 1; k++) {
    if (!((x[k] ?? Infinity) < X_SPARSE)) continue;
    const h0 = (x[k] ?? 0) - (x[k - 1] ?? 0);
    const h1 = (x[k + 1] ?? 0) - (x[k] ?? 0);
    const a = ((y[k] ?? 0) - (y[k - 1] ?? 0)) / h0;
    const b = ((y[k + 1] ?? 0) - (y[k] ?? 0)) / h1;
    if (a * b <= 0) {
      d[k] = 0;
      continue;
    }
    const parabola = (h1 * a + h0 * b) / (h0 + h1);
    const sign = Math.sign(a);
    d[k] = sign * Math.min(Math.max(0, sign * parabola), 3 * Math.min(Math.abs(a), Math.abs(b)));
  }
  return d;
}

/** Rule 1372 (d): at each row the mean of the cubic Hermite interpolant's
 *  two one-sided second derivatives (at the ends, its one side's). */
function curvatures(x: readonly number[], y: readonly number[], d: Float64Array): Float64Array {
  const n = x.length;
  const m = new Float64Array(n);
  const left = new Float64Array(n).fill(NaN);
  const right = new Float64Array(n).fill(NaN);
  for (let k = 0; k + 1 < n; k++) {
    const h = (x[k + 1] ?? 0) - (x[k] ?? 0);
    const y0 = y[k] ?? 0;
    const y1 = y[k + 1] ?? 0;
    const d0 = (d[k] ?? 0) * h;
    const d1 = (d[k + 1] ?? 0) * h;
    right[k] = (-6 * y0 - 4 * d0 + 6 * y1 - 2 * d1) / (h * h);
    left[k + 1] = (6 * y0 + 2 * d0 - 6 * y1 + 4 * d1) / (h * h);
  }
  for (let k = 0; k < n; k++) {
    const a = left[k] ?? NaN;
    const b = right[k] ?? NaN;
    m[k] = Number.isNaN(a) ? b : Number.isNaN(b) ? a : 0.5 * (a + b);
  }
  return m;
}

/** The cubic Hermite interpolant's value and slope at t (beyond its ends,
 *  continued along its end slopes). */
function evalHermite(
  x: readonly number[],
  y: readonly number[],
  d: Float64Array,
  t: number
): [number, number] {
  const n = x.length;
  const first = x[0] ?? 0;
  const last = x[n - 1] ?? 0;
  if (t <= first) return [(y[0] ?? 0) + (d[0] ?? 0) * (t - first), d[0] ?? 0];
  if (t >= last) return [(y[n - 1] ?? 0) + (d[n - 1] ?? 0) * (t - last), d[n - 1] ?? 0];
  const k = interval(x, t);
  const h = (x[k + 1] ?? 0) - (x[k] ?? 0);
  const u = (t - (x[k] ?? 0)) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  const y0 = y[k] ?? 0;
  const y1 = y[k + 1] ?? 0;
  const d0 = (d[k] ?? 0) * h;
  const d1 = (d[k + 1] ?? 0) * h;
  return [
    (2 * u3 - 3 * u2 + 1) * y0 + (u3 - 2 * u2 + u) * d0 + (-2 * u3 + 3 * u2) * y1 + (u3 - u2) * d1,
    ((6 * u2 - 6 * u) * y0 +
      (3 * u2 - 4 * u + 1) * d0 +
      (-6 * u2 + 6 * u) * y1 +
      (3 * u2 - 2 * u) * d1) /
      h,
  ];
}

/** Rule 1373: below 50 000 K (his rows 500–2 000 K apart) the quintic, C²;
 *  from 50 000 K up (rows 10 000 K and more apart) the cubic, C¹ — the
 *  interval chosen by its lower row. */
const X_SPARSE = Math.log(50_000);
function evalAlong(
  x: readonly number[],
  y: readonly number[],
  d: Float64Array,
  m: Float64Array,
  t: number
): [number, number] {
  const k = t <= (x[0] ?? 0) ? 0 : interval(x, t);
  return (x[k] ?? 0) >= X_SPARSE - 1e-12 ? evalHermite(x, y, d, t) : evalQuintic(x, y, d, m, t);
}

/** The quintic Hermite interpolant (values, slopes, second derivatives at
 *  the rows: C²) and its slope at t; beyond its ends continued along its end
 *  slopes. */
function evalQuintic(
  x: readonly number[],
  y: readonly number[],
  d: Float64Array,
  m: Float64Array,
  t: number
): [number, number] {
  const n = x.length;
  const first = x[0] ?? 0;
  const last = x[n - 1] ?? 0;
  if (t <= first) return [(y[0] ?? 0) + (d[0] ?? 0) * (t - first), d[0] ?? 0];
  if (t >= last) return [(y[n - 1] ?? 0) + (d[n - 1] ?? 0) * (t - last), d[n - 1] ?? 0];
  const k = interval(x, t);
  const h = (x[k + 1] ?? 0) - (x[k] ?? 0);
  const u = (t - (x[k] ?? 0)) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  const u4 = u3 * u;
  const u5 = u4 * u;
  const y0 = y[k] ?? 0;
  const y1 = y[k + 1] ?? 0;
  const d0 = (d[k] ?? 0) * h;
  const d1 = (d[k + 1] ?? 0) * h;
  const m0 = (m[k] ?? 0) * h * h;
  const m1 = (m[k + 1] ?? 0) * h * h;
  const v =
    y0 * (1 - 10 * u3 + 15 * u4 - 6 * u5) +
    d0 * (u - 6 * u3 + 8 * u4 - 3 * u5) +
    m0 * (0.5 * u2 - 1.5 * u3 + 1.5 * u4 - 0.5 * u5) +
    y1 * (10 * u3 - 15 * u4 + 6 * u5) +
    d1 * (-4 * u3 + 7 * u4 - 3 * u5) +
    m1 * (0.5 * u3 - u4 + 0.5 * u5);
  const s =
    y0 * (-30 * u2 + 60 * u3 - 30 * u4) +
    d0 * (1 - 18 * u2 + 32 * u3 - 15 * u4) +
    m0 * (u - 4.5 * u2 + 6 * u3 - 2.5 * u4) +
    y1 * (30 * u2 - 60 * u3 + 30 * u4) +
    d1 * (-12 * u2 + 28 * u3 - 15 * u4) +
    m1 * (1.5 * u2 - 4 * u3 + 2.5 * u4);
  return [v, s / h];
}

/** Rule 1374 (c): below 50 000 K an empty cell with both neighbouring rows
 *  valued filled, in the logarithm, by the mean of the cubic along ln T and
 *  the cubic along the density (lines where the second neighbours are not
 *  valued; along the density none at the edge columns). */
export const gilmoreFilled: { table: 'pvrt' | 'ert'; T: number; column: number }[] = [];
function filledGrid(name: 'pvrt' | 'ert'): (number | null)[][] {
  const src = data[name];
  const ln = (i: number, j: number): number => {
    const v = src[i]?.[j];
    return typeof v === 'number' ? Math.log(v) : NaN;
  };
  const cubicOrLine = (xs: number[], ys: number[], t: number): number => {
    // xs, ys: the second neighbour below, the first below, the first above,
    // the second above.
    const inner = [1, 2];
    const use = ys.every(Number.isFinite) ? [0, 1, 2, 3] : inner;
    if (!use.every((k) => Number.isFinite(ys[k] ?? NaN))) return NaN;
    let sum = 0;
    for (const p of use) {
      let w = ys[p] ?? 0;
      for (const q of use) if (q !== p) w *= (t - (xs[q] ?? 0)) / ((xs[p] ?? 0) - (xs[q] ?? 0));
      sum += w;
    }
    return sum;
  };
  return src.map((row, i) =>
    row.map((v, j) => {
      if (typeof v === 'number') return v;
      if (!((XS[i] ?? Infinity) < X_SPARSE) || i < 1 || i + 1 >= NX) return null;
      if (!Number.isFinite(ln(i - 1, j)) || !Number.isFinite(ln(i + 1, j))) return null;
      const alongT = cubicOrLine(
        [XS[i - 2] ?? NaN, XS[i - 1] ?? NaN, XS[i + 1] ?? NaN, XS[i + 2] ?? NaN],
        [i >= 2 ? ln(i - 2, j) : NaN, ln(i - 1, j), ln(i + 1, j), ln(i + 2, j)],
        XS[i] ?? NaN
      );
      const alongY =
        j >= 1 && j + 1 < NY
          ? cubicOrLine(
              [YS[j - 2] ?? NaN, YS[j - 1] ?? NaN, YS[j + 1] ?? NaN, YS[j + 2] ?? NaN],
              [j >= 2 ? ln(i, j - 2) : NaN, ln(i, j - 1), ln(i, j + 1), ln(i, j + 2)],
              YS[j] ?? NaN
            )
          : NaN;
      const both = [alongT, alongY].filter(Number.isFinite);
      if (both.length === 0) return null;
      gilmoreFilled.push({
        table: name,
        T: data.temperatures[i] ?? NaN,
        column: data.columns[j] ?? NaN,
      });
      return Math.exp(both.reduce((a, b) => a + b, 0) / both.length);
    })
  );
}
const PVRT = filledGrid('pvrt');
const ERT = filledGrid('ert');

/** Rule 1363 (c): each column's read rows — x, a = ln(PV/RT), ζ = ln(E/RT)
 *  + x — and their slopes; a null cell skipped (the list kept). */
export const gilmoreSkipped: { table: 'pvrt' | 'ert'; T: number; column: number }[] = [];
interface Column {
  xa: number[];
  a: number[];
  da: Float64Array;
  ma: Float64Array;
  xz: number[];
  zeta: number[];
  dz: Float64Array;
  mz: Float64Array;
}
const COLUMNS: Column[] = data.columns.map((column, j) => {
  const xa: number[] = [];
  const a: number[] = [];
  const xz: number[] = [];
  const zeta: number[] = [];
  for (let i = 0; i < NX; i++) {
    const t = data.temperatures[i] ?? NaN;
    const pv = PVRT[i]?.[j];
    const er = ERT[i]?.[j];
    if (typeof pv === 'number') {
      xa.push(XS[i] ?? NaN);
      a.push(Math.log(pv));
    } else gilmoreSkipped.push({ table: 'pvrt', T: t, column });
    if (typeof er === 'number') {
      xz.push(XS[i] ?? NaN);
      zeta.push(Math.log(er) + (XS[i] ?? NaN));
    } else gilmoreSkipped.push({ table: 'ert', T: t, column });
  }
  // Rule 1363 (c): his energy rises with T at every column, or no build.
  for (let k = 1; k < zeta.length; k++)
    if (!((zeta[k] ?? 0) > (zeta[k - 1] ?? 0)))
      throw new Error(`airGilmore: his energy does not rise with T at column ${String(column)}`);
  const da = denseSlopes(xa, a);
  const dz = denseSlopes(xz, zeta);
  const mz = curvatures(xz, zeta, dz);
  // Rule 1372 (d): ζ still rising between every pair of rows.
  for (let k = 0; k + 1 < xz.length; k++)
    for (let q = 0; q <= 40; q++) {
      const t = (xz[k] ?? 0) + (((xz[k + 1] ?? 0) - (xz[k] ?? 0)) * q) / 40;
      if (!(evalAlong(xz, zeta, dz, mz, t)[1] > 0))
        throw new Error(`airGilmore: his energy falls between rows at column ${String(column)}`);
    }
  return { xa, a, da, ma: curvatures(xa, a, da), xz, zeta, dz, mz };
});

const KY = notAKnot(YS);

/** a, b and their derivatives in Y and x at (Y, x), inside his data's Y. */
interface Ab {
  a: number;
  b: number;
  aY: number;
  bY: number;
  ax: number;
  bx: number;
}
const va = new Float64Array(NY);
const vb = new Float64Array(NY);
const sa = new Float64Array(NY);
const sb = new Float64Array(NY);
const mTmp = new Float64Array(NY);
function across(v: Float64Array, y: number): [number, number] {
  return evalSpline(YS, v, times(KY, v, mTmp), y);
}
function ab(y: number, x: number): Ab {
  for (let j = 0; j < NY; j++) {
    const c = COLUMNS[j];
    if (c === undefined) continue;
    const [a, ax] = evalAlong(c.xa, c.a, c.da, c.ma, x);
    const [z, zx] = evalAlong(c.xz, c.zeta, c.dz, c.mz, x);
    va[j] = a;
    sa[j] = ax;
    vb[j] = z - x;
    sb[j] = zx - 1;
  }
  const [a, aY] = across(va, y);
  const [b, bY] = across(vb, y);
  return { a, b, aY, bY, ax: across(sa, y)[0], bx: across(sb, y)[0] };
}

/** His Z at (Y, T) and ∂Z/∂Y there, inside his data's Y. */
export function gilmoreZ(y: number, t: number): { z: number; zY: number } {
  const v = ab(Math.min(GILMORE_Y_MAX, Math.max(GILMORE_Y_MIN, y)), Math.log(t));
  return { z: (v.b + Math.log(t)) / LN10 + Z_SHIFT, zY: v.bY / LN10 };
}

export interface GilmoreValue {
  /** γ̃ and its derivatives in Y and Z. */
  f: number;
  fY: number;
  fZ: number;
  /** ln T (his temperature; NaN in the continuations). */
  x: number;
}

/** Inside his data: γ̃ at (Y, Z) by Newton on x, from a guess. */
function inside(y: number, z: number, guess: number): GilmoreValue {
  // Rule 1363 (c): Newton kept inside [ln 10⁴, ln 10⁶] by bisection.
  let lo = XS[0] ?? NaN;
  let hi = GILMORE_X_TOP;
  let x = Math.min(hi, Math.max(lo, guess));
  let v = ab(y, x);
  for (let k = 0; k < 200; k++) {
    const zz = (v.b + x) / LN10 + Z_SHIFT;
    if (zz < z) lo = x;
    else hi = x;
    const zx = (v.bx + 1) / LN10;
    let next = x + (z - zz) / zx;
    if (!(next > lo && next < hi)) next = 0.5 * (lo + hi);
    const step = next - x;
    x = next;
    v = ab(y, x);
    if (Math.abs(step) < 1e-13 || hi - lo < 1e-14) break;
  }
  const g = Math.exp(v.a - v.b);
  const zx = (v.bx + 1) / LN10;
  const zY = v.bY / LN10;
  const gZ = (g * (v.ax - v.bx)) / zx;
  return { f: 1 + g, fZ: gZ, fY: g * (v.aY - v.bY) - gZ * zY, x };
}

/** J(s) = s − s³ + s⁴/2 (1/2 beyond s = 1) and J'(s). */
function letDown(s: number): [number, number] {
  if (s >= 1) return [0.5, 0];
  const s2 = s * s;
  return [s - s2 * s + 0.5 * s2 * s2, 1 - 3 * s2 + 2 * s2 * s];
}

/** Inside his Y range: the top continuation in Z above 1 000 000 K. */
function column(y: number, z: number, guess: number): GilmoreValue {
  const top = ab(y, GILMORE_X_TOP);
  const zTop = (top.b + GILMORE_X_TOP) / LN10 + Z_SHIFT;
  if (z <= zTop) return inside(y, z, Math.min(guess, GILMORE_X_TOP));
  // φ = φ_M + S·δ·J(s), s = (Z − Z_M)/δ; φ_Y by central differences (h =
  // 10⁻⁵) of the continued φ, its Y-dependence carried by Z_M(Y) and S(Y).
  const phiAt = (yy: number): number => {
    const t = ab(yy, GILMORE_X_TOP);
    const zM = (t.b + GILMORE_X_TOP) / LN10 + Z_SHIFT;
    const m = inside(yy, zM, GILMORE_X_TOP);
    const slope = m.fZ / (m.f - 1);
    return Math.log(m.f - 1) + slope * DELTA * letDown((z - zM) / DELTA)[0];
  };
  const m = inside(y, zTop, GILMORE_X_TOP);
  const slope = m.fZ / (m.f - 1);
  const [j, dj] = letDown((z - zTop) / DELTA);
  const g = Math.exp(Math.log(m.f - 1) + slope * DELTA * j);
  const h = 1e-5;
  const yLo = Math.max(GILMORE_Y_MIN, y - h);
  const yHi = Math.min(GILMORE_Y_MAX, y + h);
  const phiY = (phiAt(yHi) - phiAt(yLo)) / (yHi - yLo);
  return { f: 1 + g, fZ: g * slope * dj, fY: g * phiY, x: NaN };
}

/**
 * γ̃ of Gilmore's air at (Y, Z) with the continuations of rules 1361 (b) and
 * 1364 (b): beyond his densest and his thinnest column φ continued in Y with
 * its slope let down. `guess` is a starting ln T for the Newton (a
 * neighbour's `x`).
 */
export function gilmoreGamma(y: number, z: number, guess = Math.log(3e4)): GilmoreValue {
  if (y > GILMORE_Y_MIN && y <= GILMORE_Y_MAX) return column(y, z, guess);
  // φ = φ(Y_E) + φ_Y(Y_E)·δ·J(s), s = |Y − Y_E|/δ, at fixed Z, Y_E his
  // nearer end column (rule 1364 (b): below as above); φ_Z by central
  // differences in Z (h = 10⁻⁵).
  const edge = y > GILMORE_Y_MAX ? GILMORE_Y_MAX : GILMORE_Y_MIN;
  const sign = y > GILMORE_Y_MAX ? 1 : -1;
  const [j, dj] = letDown(Math.abs(y - edge) / DELTA);
  const phi = (zz: number): number => {
    const m = column(edge, zz, guess);
    const g = m.f - 1;
    return Math.log(g) + sign * (m.fY / g) * DELTA * j;
  };
  const m = column(edge, z, guess);
  const g0 = m.f - 1;
  const g = Math.exp(Math.log(g0) + sign * (m.fY / g0) * DELTA * j);
  const h = 1e-5;
  const phiZ = (phi(z + h) - phi(z - h)) / (2 * h);
  return { f: 1 + g, fY: g * (m.fY / g0) * dj, fZ: g * phiZ, x: NaN };
}

/** His Z at temperature T along Y, with rule 1361 (b)'s continuations: beyond
 *  his densest and his thinnest column let down over 0.05 (rule 1364 (b)). */
function isotherm(y: number, t: number): { z: number; zY: number } {
  if (y > GILMORE_Y_MIN && y <= GILMORE_Y_MAX) return gilmoreZ(y, t);
  const edge = y > GILMORE_Y_MAX ? GILMORE_Y_MAX : GILMORE_Y_MIN;
  const sign = y > GILMORE_Y_MAX ? 1 : -1;
  const m = gilmoreZ(edge, t);
  const [j, dj] = letDown(Math.abs(y - edge) / DELTA);
  return { z: m.z + sign * m.zY * DELTA * j, zY: m.zY * dj };
}

/** Rule 1362 (b): the join's band, his Z at 10 000 K and at 14 000 K — the
 *  top raised to keep the band at least about 0.1 wide (rule 1376 (c)). */
export const GILMORE_BAND_T = [10_000, 14_000] as const;
/** Rule 1376 (c): the band's least width in Z and the smooth maximum's ε. */
const BAND_WIDTH = 0.1;
const BAND_EPS = 0.02;
export function gilmoreBand(y: number): { zl: number; zlY: number; zu: number; zuY: number } {
  const lo = isotherm(y, GILMORE_BAND_T[0]);
  const hi = isotherm(y, GILMORE_BAND_T[1]);
  // Z_U' = Z_L + W + s(Z_U − Z_L − W), s(x) = (x + √(x² + ε²))/2.
  const x = hi.z - lo.z - BAND_WIDTH;
  const root = Math.sqrt(x * x + BAND_EPS * BAND_EPS);
  const s = 0.5 * (x + root);
  const ds = 0.5 * (1 + x / root);
  return {
    zl: lo.z,
    zlY: lo.zY,
    zu: lo.z + BAND_WIDTH + s,
    zuY: lo.zY + ds * (hi.zY - lo.zY),
  };
}

/** The top of his data at Y: his Z at 1 000 000 K (rule 1361 (e)). */
export function gilmoreDataTop(y: number): number {
  return isotherm(y, Math.exp(GILMORE_X_TOP)).z;
}
