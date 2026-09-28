/**
 * Rules 1356 (b), 1361 (a) and 1370 (`src/physics/validation/blastSolverRules.ts`):
 * Gilmore 1967's Tables 102 (PV/RT) and 105 (E/RT), 10 000–1 000 000 K, log
 * density ratio −7 … +1, into the project — the first transcription
 * (amanuense-H.json), the blind second reading of the flagged cells
 * (amanuense-H2.json) and the blind third reading of the disputed ones
 * (amanuense-H3.json), reconciled through his three tables (Table 109 is
 * PV/E) by rule 1370 (b):
 *   1. two readers agreeing give a cell's value; one reading is a single;
 *      readings that differ are candidates;
 *   2. a disputed cell whose other two tables are valued: the candidate
 *      passing check (1) — Table 109 against (PV/RT)/(E/RT) within the
 *      four figures' rounding — if exactly one does; several disputed
 *      cells at one point: the one combination passing (1) (rule 1371);
 *   3. a (T, column) whose three values fail (1): the cell least in line
 *      with its own table's neighbours (the largest ratio of its second
 *      difference of the logarithm, along T and along density, to five times
 *      the local median) is set aside;
 *   4. a disputed cell still open: the candidate passing check (2), if
 *      exactly one does; else set aside;
 *   5. an empty cell of 102 or 105 derived from the other two tables only if
 *      both are agreed.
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

/** Whether check (1) can be computed at (i, j): all three tables read. */
function gammaComputable(i: number, j: number): boolean {
  return (['102', '105', '109'] as const).every((t) => value(at(t, i, j)) !== null);
}

const H3FILE = `${DIR}/amanuense-H3.json`;
const H3 = existsSync(H3FILE)
  ? (JSON.parse(readFileSync(H3FILE, 'utf8')) as {
      cells: { table: Name; T: number; column: number; value: string | null }[];
    })
  : null;

/** Every reader's printed string for a cell (H's always; H2's and H3's where
 *  they read it), nulls dropped. */
function readings(t: Name, i: number, j: number): string[] {
  const T = temps[i];
  const column = cols[j];
  const out: (string | null | undefined)[] = [H.tables[t].rows[i]?.values[j]];
  for (const R of [H2, H3])
    out.push(R?.cells.find((x) => x.table === t && x.T === T && x.column === column)?.value);
  return out.filter((x): x is string => typeof x === 'string' && value(x) !== null);
}
/** The value two readers agree on, or null. */
function agreedOf(t: Name, i: number, j: number): string | null {
  const r = readings(t, i, j);
  for (let a = 0; a < r.length; a++)
    for (let b = a + 1; b < r.length; b++) if (value(r[a]) === value(r[b])) return r[a] ?? null;
  return null;
}

/** How far a cell stands out of its table's neighbours: the largest ratio,
 *  over the second differences of ln it enters along T and along density,
 *  to five times the local median (above 1: out of line). */
function outOfLine(t: Name, i: number, j: number): number {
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
  let worst = 0;
  for (const [d, di, dj] of [
    [dT, 1, 0],
    [dR, 0, 1],
  ] as const)
    for (let k = -1; k <= 1; k++) {
      const a = i + k * di;
      const b = j + k * dj;
      if (a < 1 || a + 1 >= temps.length || b < 1 || b + 1 >= cols.length) continue;
      const v = d(a, b);
      if (!Number.isFinite(v)) continue;
      const near: number[] = [];
      for (let p = -3; p <= 3; p++)
        for (let q = -3; q <= 3; q++) {
          if (p === 0 && q === 0) continue;
          const aa = a + p;
          const bb = b + q;
          if (aa < 1 || aa + 1 >= temps.length || bb < 1 || bb + 1 >= cols.length) continue;
          const w = d(aa, bb);
          if (Number.isFinite(w)) near.push(w);
        }
      near.sort((x, y) => x - y);
      const median = near[Math.floor(near.length / 2)] ?? NaN;
      if (v > 1e-3) worst = Math.max(worst, v / (5 * median));
    }
  return worst;
}

type Why = 'agreed' | 'single' | 'check (1)' | 'check (2)';
const settled = new Map<string, Why>();
const setAside: { table: Name; T: number; column: number; why: string }[] = [];
const key = (t: Name, i: number, j: number): string => `${t}:${String(i)}:${String(j)}`;
const put = (t: Name, i: number, j: number, s: string | null): void => {
  const row = grid[t][i];
  if (row !== undefined) row[j] = s;
};
const tables = ['102', '105', '109'] as const;
const open: { t: Name; i: number; j: number; candidates: string[] }[] = [];

// Step 1.
for (const t of tables)
  for (let i = 0; i < temps.length; i++)
    for (let j = 0; j < cols.length; j++) {
      const r = readings(t, i, j);
      const agreed = agreedOf(t, i, j);
      if (agreed !== null) {
        put(t, i, j, agreed);
        settled.set(key(t, i, j), 'agreed');
      } else if (r.length === 1) {
        put(t, i, j, r[0] ?? null);
        settled.set(key(t, i, j), 'single');
      } else {
        put(t, i, j, null);
        if (r.length > 1) open.push({ t, i, j, candidates: r });
      }
    }

// Step 2: a disputed cell, the other two valued — the one candidate passing (1).
const others = (t: Name): Name[] => tables.filter((x) => x !== t);
for (const c of [...open]) {
  if (!others(c.t).every((o) => value(at(o, c.i, c.j)) !== null)) continue;
  const passing = c.candidates.filter((s) => {
    put(c.t, c.i, c.j, s);
    return gammaHolds(c.i, c.j);
  });
  put(c.t, c.i, c.j, null);
  const unique = [...new Set(passing.map((s) => value(s)))];
  if (unique.length === 1) {
    put(c.t, c.i, c.j, passing[0] ?? null);
    settled.set(key(c.t, c.i, c.j), 'check (1)');
    open.splice(open.indexOf(c), 1);
  }
}

// Step 2, extended (rule 1371 (c)): several disputed cells at one (T,
// column) — the one combination of their candidates passing (1).
for (let i = 0; i < temps.length; i++)
  for (let j = 0; j < cols.length; j++) {
    const here = open.filter((c) => c.i === i && c.j === j);
    if (here.length < 2) continue;
    const rest = tables.filter((t) => !here.some((c) => c.t === t));
    if (!rest.every((t) => value(at(t, i, j)) !== null)) continue;
    const combos: string[][] = [[]];
    for (const c of here)
      combos.splice(
        0,
        combos.length,
        ...combos.flatMap((prefix) => c.candidates.map((s) => [...prefix, s]))
      );
    const passing = combos.filter((combo) => {
      for (const [k, c] of here.entries()) put(c.t, i, j, combo[k] ?? null);
      return gammaHolds(i, j);
    });
    for (const c of here) put(c.t, i, j, null);
    const distinct = new Set(passing.map((combo) => combo.map((x) => value(x)).join(',')));
    if (distinct.size !== 1) continue;
    for (const [k, c] of here.entries()) {
      put(c.t, i, j, passing[0]?.[k] ?? null);
      settled.set(key(c.t, i, j), 'check (1)');
      open.splice(open.indexOf(c), 1);
    }
  }

// Step 3: a (T, column) failing (1) — the cell least in line set aside.
for (let i = 0; i < temps.length; i++)
  for (let j = 0; j < cols.length; j++) {
    if (!gammaComputable(i, j) || gammaHolds(i, j)) continue;
    let blamed: Name = '102';
    let score = -1;
    for (const t of tables) {
      const s = outOfLine(t, i, j);
      if (s > score) {
        score = s;
        blamed = t;
      }
    }
    put(blamed, i, j, null);
    settled.delete(key(blamed, i, j));
    setAside.push({
      table: blamed,
      T: temps[i] ?? NaN,
      column: cols[j] ?? NaN,
      why: `check (1) failed; least in line (${score.toFixed(2)})`,
    });
  }

// Step 4: a disputed cell still open — the one candidate passing (2).
for (const c of open) {
  const passing = c.candidates.filter((s) => {
    put(c.t, c.i, c.j, s);
    return outOfLine(c.t, c.i, c.j) <= 1;
  });
  const unique = [...new Set(passing.map((s) => value(s)))];
  if (unique.length === 1) {
    put(c.t, c.i, c.j, passing[0] ?? null);
    settled.set(key(c.t, c.i, c.j), 'check (2)');
  } else {
    put(c.t, c.i, c.j, null);
    setAside.push({
      table: c.t,
      T: temps[c.i] ?? NaN,
      column: cols[c.j] ?? NaN,
      why: `disputed, ${String(unique.length)} candidates passing (2)`,
    });
  }
}

// Step 5: an empty cell of 102 or 105 derived from the other two, both agreed.
const derived: { table: Name; T: number; column: number }[] = [];
const fourFigures = (v: number): string => {
  const e = Math.floor(Math.log10(v));
  const m = v / 10 ** e;
  return `${m.toFixed(3)}E${e < 0 ? '-' : ' '}${String(Math.abs(e)).padStart(2, '0')}`;
};
for (let i = 0; i < temps.length; i++)
  for (let j = 0; j < cols.length; j++) {
    const z = value(at('102', i, j));
    const e = value(at('105', i, j));
    const g = value(at('109', i, j));
    const isAgreed = (t: Name): boolean => settled.get(key(t, i, j)) === 'agreed';
    if (g === null || !isAgreed('109')) continue;
    if (e === null && z !== null && isAgreed('102')) {
      put('105', i, j, fourFigures(z / g));
      derived.push({ table: '105', T: temps[i] ?? NaN, column: cols[j] ?? NaN });
    } else if (z === null && e !== null && isAgreed('105')) {
      put('102', i, j, fourFigures(g * e));
      derived.push({ table: '102', T: temps[i] ?? NaN, column: cols[j] ?? NaN });
    }
  }

const numbers = (t: Name): (number | null)[][] => grid[t].map((row) => row.map((s) => value(s)));
const tally = (w: Why): number => [...settled.values()].filter((x) => x === w).length;
writeFileSync(
  'src/physics/solvers/blast2d/airEosGilmore.json',
  `${JSON.stringify({
    source:
      'Gilmore 1967, DASA 1917-1 (DTIC AD0654054), Tables 102 (PV/RT) and 105 (E/RT) of equilibrium air; one transcription, its flagged cells read again blind twice, reconciled through his Table 109 (rules 1356 (b), 1361, 1370)',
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
    reconciliation: {
      agreed: tally('agreed'),
      single: tally('single'),
      byCheck1: tally('check (1)'),
      byCheck2: tally('check (2)'),
      setAside,
      derived,
    },
  })}\n`
);
console.log(
  `settled: agreed ${String(tally('agreed'))}, single ${String(tally('single'))}, by check (1) ${String(tally('check (1)'))}, by check (2) ${String(tally('check (2)'))}; set aside ${String(setAside.length)}; derived ${String(derived.length)}`
);
for (const x of setAside)
  console.log(`  set aside T${x.table} ${String(x.T)} K col ${String(x.column)}: ${x.why}`);
console.log(
  `  derived: ${derived.map((m) => `T${m.table} ${String(m.T)} K col ${String(m.column)}`).join('; ')}`
);
console.log(
  `empty: PV/RT ${String(
    numbers('102')
      .flat()
      .filter((x) => x === null).length
  )}, E/RT ${String(
    numbers('105')
      .flat()
      .filter((x) => x === null).length
  )}`
);
