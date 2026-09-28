/**
 * Rules 1356 (b) and 1361 (a) (`src/physics/validation/blastSolverRules.ts`):
 * Gilmore 1967's Tables 102 (PV/RT) and 105 (E/RT), 10 000–1 000 000 K, log
 * density ratio −7 … +1, into the project — the first transcription
 * (amanuense-H.json) with the blind second reading of the flagged cells
 * (amanuense-H2.json) merged by a policy fixed before the second reading
 * came back:
 *   - the same in both: confirmed;
 *   - different (or null in one): the reading with which the cell passes
 *     the checks of `scripts/verify-gilmore-transcription.ts` — (1) Table
 *     109 against (PV/RT)/(E/RT) within the rounding, (2) the second
 *     differences of the logarithm along T and along density within five
 *     times their local median — is taken; if both pass or neither does,
 *     the cell is null (filled later by rule 1361 (a)'s cubic).
 * Then (rule 1365 (b)) a cell of Table 102 or 105 read the same twice that
 * fails both checks is a misprint of the page, and is null too.
 *
 *   pnpm exec tsx scripts/build-gilmore-json.ts
 *
 * Writes src/physics/solvers/blast2d/airEosGilmore.json.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';

type Name = '102' | '105' | '109';
interface Table {
  columns: number[];
  rows: { T: number; values: (string | null)[]; pages: number[] }[];
}
const DIR = `${process.env.HOME ?? ''}/Desktop/Nimbus-laboratorio/trascrizioni/gilmore`;
const H = JSON.parse(readFileSync(`${DIR}/amanuense-H.json`, 'utf8')) as {
  tables: Record<Name, Table>;
};
const H2FILE = `${DIR}/amanuense-H2.json`;
const H2 = existsSync(H2FILE)
  ? (JSON.parse(readFileSync(H2FILE, 'utf8')) as {
      cells: { table: Name; T: number; column: number; value: string | null }[];
    })
  : null;

function value(s: string | null | undefined): number | null {
  if (s === null || s === undefined) return null;
  const m = /^\s*([0-9]+\.[0-9]+)\s*E\s*([-+]?)\s*([0-9]+)\s*$/.exec(s);
  if (m === null) return null;
  return Number(m[1]) * 10 ** (Number(m[3]) * (m[2] === '-' ? -1 : 1));
}
function half(s: string | null | undefined): number {
  const m = /^\s*([0-9]+)\.([0-9]+)\s*E\s*([-+]?)\s*([0-9]+)\s*$/.exec(s ?? '');
  if (m === null) return NaN;
  return 0.5 * 10 ** (Number(m[4]) * (m[3] === '-' ? -1 : 1) - (m[2]?.length ?? 0));
}

const cols = H.tables['102'].columns;
const temps = H.tables['102'].rows.map((r) => r.T);
// The working grid of printed strings, per table.
const grid: Record<Name, (string | null)[][]> = {
  '102': H.tables['102'].rows.map((r) => [...r.values]),
  '105': H.tables['105'].rows.map((r) => [...r.values]),
  '109': H.tables['109'].rows.map((r) => [...r.values]),
};
const at = (t: Name, i: number, j: number): string | null => grid[t][i]?.[j] ?? null;

/** Check (1) at (i, j): Table 109 against (PV/RT)/(E/RT) within rounding
 *  (true when a value is missing: nothing to hold against). */
function gammaHolds(i: number, j: number): boolean {
  const z = value(at('102', i, j));
  const e = value(at('105', i, j));
  const g = value(at('109', i, j));
  if (z === null || e === null || g === null) return true;
  const ratio = z / e;
  const bound =
    ratio * (half(at('102', i, j)) / z + half(at('105', i, j)) / e) + half(at('109', i, j));
  return Math.abs(g - ratio) <= 1.01 * bound;
}

/** Check (2) at (i, j) of a table (102 or 105): the cell's second
 *  differences of ln along ln T and along density within five times the
 *  local median of their neighbours' (or 10⁻³). */
function smoothHolds(t: Name, i: number, j: number): boolean {
  if (t === '109') return true;
  const lnv = (a: number, b: number): number => Math.log(value(at(t, a, b)) ?? NaN);
  const dT = (a: number, b: number): number => {
    const x0 = Math.log(temps[a - 1] ?? NaN);
    const x1 = Math.log(temps[a] ?? NaN);
    const x2 = Math.log(temps[a + 1] ?? NaN);
    const s1 = (lnv(a, b) - lnv(a - 1, b)) / (x1 - x0);
    const s2 = (lnv(a + 1, b) - lnv(a, b)) / (x2 - x1);
    return Math.abs(s2 - s1) / (0.5 * (x2 - x0));
  };
  const dR = (a: number, b: number): number =>
    Math.abs(lnv(a, b + 1) - 2 * lnv(a, b) + lnv(a, b - 1));
  for (const [d, di, dj] of [
    [dT, 1, 0],
    [dR, 0, 1],
  ] as const) {
    // Every second difference this cell enters.
    for (let k = -1; k <= 1; k++) {
      const a = i + k * di;
      const b = j + k * dj;
      if (a < 1 || a + 1 >= temps.length || b < 0 || b >= cols.length) continue;
      if (dj === 1 && (b < 1 || b + 1 >= cols.length)) continue;
      const v = d(a, b);
      if (!Number.isFinite(v)) continue;
      const near: number[] = [];
      for (let p = -3; p <= 3; p++)
        for (let q = -3; q <= 3; q++) {
          if (p === 0 && q === 0) continue;
          const aa = a + p;
          const bb = b + q;
          if (aa < 1 || aa + 1 >= temps.length || bb < 0 || bb >= cols.length) continue;
          if (dj === 1 && (bb < 1 || bb + 1 >= cols.length)) continue;
          const w = d(aa, bb);
          if (Number.isFinite(w)) near.push(w);
        }
      near.sort((x, y) => x - y);
      const median = near[Math.floor(near.length / 2)] ?? NaN;
      if (v > 5 * median && v > 1e-3) return false;
    }
  }
  return true;
}

const outcome: {
  table: Name;
  T: number;
  column: number;
  first: 'same' | 'second' | 'first' | 'null';
}[] = [];
if (H2 !== null)
  for (const c of H2.cells) {
    const i = temps.indexOf(c.T);
    const j = cols.indexOf(c.column);
    const first = at(c.table, i, j);
    const second = c.value;
    if (first !== null && second !== null && value(first) === value(second)) {
      outcome.push({ table: c.table, T: c.T, column: c.column, first: 'same' });
      continue;
    }
    const passes = (reading: string | null): boolean => {
      if (reading === null || value(reading) === null) return false;
      const row = grid[c.table][i];
      if (row === undefined) return false;
      const kept = row[j] ?? null;
      row[j] = reading;
      const ok = gammaHolds(i, j) && smoothHolds(c.table, i, j);
      row[j] = kept;
      return ok;
    };
    const a = passes(first);
    const b = passes(second);
    const row = grid[c.table][i];
    if (row === undefined) continue;
    if (a && !b) {
      outcome.push({ table: c.table, T: c.T, column: c.column, first: 'first' });
    } else if (b && !a) {
      row[j] = second;
      outcome.push({ table: c.table, T: c.T, column: c.column, first: 'second' });
    } else {
      row[j] = null;
      outcome.push({ table: c.table, T: c.T, column: c.column, first: 'null' });
    }
  }

// Rule 1365 (b): a cell of 102 or 105 read the same twice that fails both
// check (1) and check (2) is a misprint of the page, skipped.
const misprints: { table: Name; T: number; column: number }[] = [];
for (const x of outcome) {
  if (x.first !== 'same' || x.table === '109') continue;
  const i = temps.indexOf(x.T);
  const j = cols.indexOf(x.column);
  if (!gammaHolds(i, j) && !smoothHolds(x.table, i, j)) {
    const row = grid[x.table][i];
    if (row !== undefined) row[j] = null;
    misprints.push({ table: x.table, T: x.T, column: x.column });
  }
}

const numbers = (t: Name): (number | null)[][] => grid[t].map((row) => row.map((s) => value(s)));
const count = (k: string): number => outcome.filter((x) => x.first === k).length;
writeFileSync(
  'src/physics/solvers/blast2d/airEosGilmore.json',
  `${JSON.stringify({
    source:
      'Gilmore 1967, DASA 1917-1 (DTIC AD0654054), Tables 102 (PV/RT) and 105 (E/RT) of equilibrium air; one transcription, its flagged cells read again blind (rules 1356 (b), 1361, 1365)',
    reference: {
      rho_g_per_cm3: 1.2923e-3,
      R_J_per_mol_K: 8.3143,
      M_kg_per_mol: 0.028_964,
      energyZero: 'E0 = 0 for N2, O2, Ar and CO2 gases (his p. 24, Table 1 p. 69)',
    },
    columns: cols,
    temperatures: temps,
    pvrt: numbers('102'),
    ert: numbers('105'),
    secondReading: {
      cells: outcome.length,
      same: count('same'),
      firstKept: count('first'),
      secondTaken: count('second'),
      nulled: count('null'),
      misprints,
    },
  })}\n`
);
console.log(
  `misprints skipped (rule 1365 (b)): ${misprints.map((m) => `T${m.table} ${String(m.T)} K col ${String(m.column)}`).join('; ') || 'none'}`
);
console.log(
  `second reading: ${String(outcome.length)} cells — the same ${String(count('same'))}, the first kept ${String(count('first'))}, the second taken ${String(count('second'))}, null ${String(count('null'))}; nulls left: PV/RT ${String(
    numbers('102')
      .flat()
      .filter((x) => x === null).length
  )}, E/RT ${String(
    numbers('105')
      .flat()
      .filter((x) => x === null).length
  )}`
);
