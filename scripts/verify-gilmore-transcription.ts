/**
 * Rule 1356 (b) (`src/physics/validation/blastSolverRules.ts`): the checks of
 * the single transcription of Gilmore 1967 (DASA 1917-1), Tables 102 (PV/RT),
 * 105 (E/RT) and 109 (the effective gamma), in place of a second one:
 *   (1) the three tables against each other — Table 109 (printed «effective
 *       gamma − 1 = PV/E») against (PV/RT)/(E/RT), within the four figures'
 *       rounding propagated;
 *   (2) smoothness — the second difference of ln(PV/RT) and ln(E/RT) along
 *       ln T and along the log density beyond five times its local median
 *       flags a cell;
 *   (3) the overlap — at 10 000–15 000 K against Hilsenrath & Klein
 *       (independent) within 2 %; and (3b) below the fit's effective edge
 *       Z_h against RP-1181 (the blended fit's γ̃ = h/e) within its 4 %.
 * Every flagged cell is to be read again from the page, blind to its first
 * reading (rule 1356 (b)).
 *
 *   pnpm exec tsx scripts/verify-gilmore-transcription.ts
 *
 * Writes src/physics/validation/verifyGilmoreTranscription.json.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import {
  AIR_COLD_Z,
  AIR_R,
  AIR_RHO0,
  AIR_T0,
  airEffectiveEdge,
  airGammaBlended,
} from '../src/physics/solvers/blast2d/airEos.js';
import hk from '../src/physics/validation/hilsenrathKlein49.json';

interface Table {
  columns: number[];
  rows: { T: number; values: (string | null)[]; pages: number[] }[];
}
const H = JSON.parse(
  readFileSync(
    `${process.env.HOME ?? ''}/Desktop/Nimbus-laboratorio/trascrizioni/gilmore/amanuense-H.json`,
    'utf8'
  )
) as { tables: Record<'102' | '105' | '109', Table> };

/** A printed value «2.282E 00», «1.017E 01», «4.1E-01» as a number (null
 *  stays null). */
function value(s: string | null): number | null {
  if (s === null) return null;
  const m = /^\s*([0-9]+\.[0-9]+)\s*E\s*([-+]?)\s*([0-9]+)\s*$/.exec(s);
  if (m === null) return NaN;
  const exp = Number(m[3]) * (m[2] === '-' ? -1 : 1);
  return Number(m[1]) * 10 ** exp;
}
/** Half the last printed digit's unit (the rounding bound). */
function half(s: string | null): number {
  if (s === null) return NaN;
  const m = /^\s*([0-9]+)\.([0-9]+)\s*E\s*([-+]?)\s*([0-9]+)\s*$/.exec(s);
  if (m === null) return NaN;
  const exp = Number(m[4]) * (m[3] === '-' ? -1 : 1);
  return 0.5 * 10 ** (exp - (m[2]?.length ?? 0));
}

const tZ = H.tables['102'];
const tE = H.tables['105'];
const tG = H.tables['109'];
const same =
  JSON.stringify(tZ.columns) === JSON.stringify(tE.columns) &&
  JSON.stringify(tZ.columns) === JSON.stringify(tG.columns) &&
  JSON.stringify(tZ.rows.map((r) => r.T)) === JSON.stringify(tE.rows.map((r) => r.T)) &&
  JSON.stringify(tZ.rows.map((r) => r.T)) === JSON.stringify(tG.rows.map((r) => r.T));
if (!same) throw new Error('gilmore: the three tables do not share their rows and columns');
const cols = tZ.columns;
const temps = tZ.rows.map((r) => r.T);
const at = (t: Table, i: number, j: number): string | null => t.rows[i]?.values[j] ?? null;

const flags: {
  check: string;
  table: string;
  T: number;
  column: number;
  page: number;
  detail: string;
}[] = [];
const flag = (check: string, table: string, i: number, j: number, detail: string): void => {
  const t = H.tables[table as '102'];
  flags.push({
    check,
    table,
    T: temps[i] ?? NaN,
    column: cols[j] ?? NaN,
    page: t.rows[i]?.pages[j] ?? NaN,
    detail,
  });
};

// (0) What could not be read or parsed.
for (const name of ['102', '105', '109'] as const)
  for (let i = 0; i < temps.length; i++)
    for (let j = 0; j < cols.length; j++) {
      const v = value(at(H.tables[name], i, j));
      if (v === null) flag('illegible', name, i, j, 'null in the transcription');
      else if (!Number.isFinite(v))
        flag('unparsed', name, i, j, `«${String(at(H.tables[name], i, j))}»`);
    }

// (1) Table 109 (γ − 1 = PV/E) against (PV/RT)/(E/RT), the rounding
// propagated.
let worstGamma = 0;
for (let i = 0; i < temps.length; i++)
  for (let j = 0; j < cols.length; j++) {
    const z = value(at(tZ, i, j));
    const e = value(at(tE, i, j));
    const g = value(at(tG, i, j));
    if (z === null || e === null || g === null || !Number.isFinite(z + e + g)) continue;
    const ratio = z / e;
    const bound = ratio * (half(at(tZ, i, j)) / z + half(at(tE, i, j)) / e) + half(at(tG, i, j));
    const off = Math.abs(g - ratio);
    worstGamma = Math.max(worstGamma, off / bound);
    if (off > 1.01 * bound)
      flag(
        'gamma',
        '109',
        i,
        j,
        `γ − 1 ${String(g)} against Z/Ê = ${ratio.toFixed(5)}, bound ${bound.toExponential(2)}`
      );
  }

// (2) Smoothness along ln T and along the log density.
function smooth(name: '102' | '105'): void {
  const t = H.tables[name];
  const lnv = (i: number, j: number): number => Math.log(value(at(t, i, j)) ?? NaN);
  const d2: { i: number; j: number; v: number; dir: string }[] = [];
  for (let j = 0; j < cols.length; j++)
    for (let i = 1; i + 1 < temps.length; i++) {
      const x0 = Math.log(temps[i - 1] ?? NaN);
      const x1 = Math.log(temps[i] ?? NaN);
      const x2 = Math.log(temps[i + 1] ?? NaN);
      const s1 = (lnv(i, j) - lnv(i - 1, j)) / (x1 - x0);
      const s2 = (lnv(i + 1, j) - lnv(i, j)) / (x2 - x1);
      d2.push({ i, j, v: Math.abs(s2 - s1) / (0.5 * (x2 - x0)), dir: 'T' });
    }
  for (let i = 0; i < temps.length; i++)
    for (let j = 1; j + 1 < cols.length; j++)
      d2.push({ i, j, v: Math.abs(lnv(i, j + 1) - 2 * lnv(i, j) + lnv(i, j - 1)), dir: 'ρ' });
  for (const x of d2) {
    const near = d2
      .filter(
        (y) => y.dir === x.dir && Math.abs(y.i - x.i) <= 3 && Math.abs(y.j - x.j) <= 3 && y !== x
      )
      .map((y) => y.v)
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    const median = near[Math.floor(near.length / 2)] ?? NaN;
    if (Number.isFinite(x.v) && x.v > 5 * median && x.v > 1e-3)
      flag(
        'smoothness',
        name,
        x.i,
        x.j,
        `second difference along ${x.dir} ${x.v.toExponential(2)}, local median ${median.toExponential(2)}`
      );
  }
}
smooth('102');
smooth('105');

// (3) Against Hilsenrath & Klein at 10 000–14 000 K (their Z and E/RT, the
// density interpolated in log across Gilmore's columns). Gilmore's reference
// density 1.2923·10⁻³ g/cm³ (his p. 54), theirs 1.29313 kg/m³; R per mole in
// both (8.3143·10⁷ erg/K, his pp. 11, 23; 1.98726 cal, theirs).
const RHO_REF_RATIO = Math.log10(1.29313 / 1.2923);
const hkRows: { T: number; logRho: number; z: number; e: number }[] = [];
for (const p of hk.points) {
  if (p.T < 10_000) continue;
  const v = p.values as Record<string, string | null>;
  const read = (s: string | null | undefined): number => {
    const t = (s ?? '').replace(/\s/g, '');
    const m = /^([-+]?\d*\.?\d+)([-+]\d+)$/.exec(t);
    return m === null ? Number(t) : Number(m[1]) * 10 ** Number(m[2]);
  };
  hkRows.push({ T: p.T, logRho: p.logRho, z: read(v.Z), e: read(v['E/RT']) });
}
let worstHk = 0;
for (const h of hkRows) {
  const i = temps.indexOf(h.T);
  if (i < 0) continue;
  const x = h.logRho + RHO_REF_RATIO;
  const j = cols.findIndex((c, k) => c <= x && (cols[k + 1] ?? -Infinity) >= x);
  if (j < 0) continue;
  const w = (x - (cols[j] ?? 0)) / ((cols[j + 1] ?? 1) - (cols[j] ?? 0));
  const lin = (t: Table): number => {
    const a = value(at(t, i, j)) ?? NaN;
    const b = value(at(t, i, j + 1)) ?? NaN;
    return Math.exp(Math.log(a) + w * (Math.log(b) - Math.log(a)));
  };
  const dz = Math.abs(lin(tZ) / h.z - 1);
  const de = Math.abs(lin(tE) / h.e - 1);
  worstHk = Math.max(worstHk, dz, de);
  if (dz > 0.02 || de > 0.02)
    flag(
      'hilsenrath-klein',
      dz > de ? '102' : '105',
      i,
      j,
      `Z off ${(dz * 100).toFixed(2)} %, E/RT off ${(de * 100).toFixed(2)} %`
    );
}

// (3b) Below the fit's effective edge, against RP-1181: γ̃ = 1 + PV/E at
// Y = column + log₁₀(ρ_G/ρ₀), Z = log₁₀(Ê·(R/M)·T/(R_air·T₀)), R/M with
// Gilmore's R and his air's composition (p. 53: 28.964 g/mol).
const Y_SHIFT = Math.log10(1.2923 / AIR_RHO0);
const R_OVER_M = 8.3143 / 0.028_964;
let worstFit = 0;
let belowEdge = 0;
for (let i = 0; i < temps.length; i++)
  for (let j = 0; j < cols.length; j++) {
    const z = value(at(tZ, i, j));
    const e = value(at(tE, i, j));
    if (z === null || e === null || !Number.isFinite(z + e)) continue;
    const y = (cols[j] ?? NaN) + Y_SHIFT;
    const zz = Math.log10((e * R_OVER_M * (temps[i] ?? NaN)) / (AIR_R * AIR_T0));
    if (!(zz > AIR_COLD_Z && zz < airEffectiveEdge(y).z)) continue;
    belowEdge++;
    const off = Math.abs((1 + z / e) / airGammaBlended(y, zz).f - 1);
    worstFit = Math.max(worstFit, off);
    if (off > 0.04) flag('rp-1181', '102', i, j, `γ̃ off the fit by ${(off * 100).toFixed(2)} %`);
  }

console.log(
  `(3b) ${String(belowEdge)} cells below the fit's edge, worst against RP-1181 ${(worstFit * 100).toFixed(2)} %`
);
console.log(
  `rows ${String(temps.length)}, columns ${String(cols.length)}; (1) worst |γ − 1 − Z/Ê| over its bound ${worstGamma.toFixed(2)}; (3) worst against Hilsenrath–Klein ${(worstHk * 100).toFixed(2)} %; flagged ${String(flags.length)}`
);
for (const f of flags.slice(0, 40))
  console.log(
    `  ${f.check} T${f.table} T=${String(f.T)} col ${String(f.column)} p.${String(f.page)}: ${f.detail}`
  );
writeFileSync(
  'src/physics/validation/verifyGilmoreTranscription.json',
  `${JSON.stringify(
    {
      rule: '1356 (b)',
      rows: temps.length,
      columns: cols,
      worstGamma,
      worstHk,
      belowEdge,
      worstFit,
      flags,
    },
    null,
    2
  )}\n`
);
