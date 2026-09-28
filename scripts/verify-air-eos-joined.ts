/**
 * Rules 1361 (d), (f) and 1362 (`src/physics/validation/blastSolverRules.ts`):
 * the equation of state joined to Gilmore's air, checked before the solvers
 * use it — on the table they read (`airGammaTable`, `airTabled`) and on the
 * joined function it tabulates (`airGammaJoined`).
 *
 *   (0) the table's nodes below his 10 000 K line minus one step the same to
 *       the bit as the old table's (the blended fit, top 4.5), recomputed;
 *   (1) Hilsenrath & Klein's 49 points: p within 5 %, the median within 2 %;
 *   (2) on the grid Y every 0.01 from −7.495 to 3.495, Z every 0.002 from
 *       −0.4985 to 5.4495 (between the nodes, rule 1376 (b)): γ̃ > 1, ∂p/∂e > 0, c² > 0, and
 *       𝒢 > 0 (central differences along the isentrope) at and below the
 *       data's top (`airDataTop`: his 1 000 000 K line) — beyond reported;
 *   (3) the derivatives against central differences (h = 10⁻⁶), within 10⁻⁵
 *       of max(1, |γ̃_Y|, |γ̃_Z|): the table on the whole grid, the joined
 *       function wherever Z is above his 10 000 K line minus 0.05 (the band's
 *       edges and the let-downs crossed);
 *   (4) the table against the joined function at 300 000 points (a fixed
 *       seed, Y in −7 … 3, Z in 0.58 … 5.45): γ̃ − 1 within 2·10⁻⁴, c² within
 *       0.5 %.
 *
 *   pnpm exec tsx scripts/verify-air-eos-joined.ts
 *
 * Writes src/physics/validation/verifyAirEosJoined.json.
 */

import { writeFileSync } from 'node:fs';
import {
  AIR_COLD_Z,
  AIR_RHO0,
  airDataTop,
  airGammaBlended,
  airGammaJoined,
  airGammaTable,
  airTabled,
  airTableForGpu,
  airTableNodes,
} from '../src/physics/solvers/blast2d/airEos.js';
import { gilmoreBand, gilmoreSkipped } from '../src/physics/solvers/blast2d/airGilmore.js';
import hkTable from '../src/physics/validation/hilsenrathKlein49.json';

const LN10 = Math.log(10);
const geometry = airTableForGpu();
const RT0 = geometry.rt0;

// (0) The old table's nodes, recomputed as rule 1347 built them.
const nodes = airTableNodes();
let compared = 0;
let differing = 0;
{
  const tableF64 = new Float64Array(4);
  const h = 1e-6;
  for (let m = 0; m < geometry.ny; m++) {
    const y = -7 + m * geometry.stepY;
    const zl = Math.min(
      gilmoreBand(y).zl,
      gilmoreBand(Math.min(3, y + h)).zl,
      gilmoreBand(Math.max(-7, y - h)).zl
    );
    for (let n = 0; n < geometry.nz; n++) {
      const z = AIR_COLD_Z + n * geometry.stepZ;
      if (z > zl - 0.01 || z > 4.5) break;
      const v = airGammaBlended(y, z);
      const up = airGammaBlended(Math.min(3, y + h), z);
      const down = airGammaBlended(Math.max(-7, y - h), z);
      tableF64[0] = v.f;
      tableF64[1] = v.fY;
      tableF64[2] = v.fZ;
      tableF64[3] = (up.fZ - down.fZ) / (Math.min(3, y + h) - Math.max(-7, y - h));
      const old = tableF64;
      const o = 4 * (m * geometry.nz + n);
      compared++;
      for (let k = 0; k < 4; k++) if (old[k] !== nodes[o + k]) differing++;
    }
  }
}
const nodePasses = differing === 0;
console.log(
  `(0) ${String(compared)} nodes below his 10 000 K line minus one step: ${String(differing)} numbers differ from the old table's — ${nodePasses ? 'PASSES' : 'FAILS'}`
);

// (1) Hilsenrath & Klein.
const { R_cal_per_mol_K: RCAL, M_g_per_mol: M, calorie_J: CAL } = hkTable.constants;
const rGas = (RCAL * CAL * 1000) / M;
function read(s: string | null | undefined): number {
  const t = (s ?? '').replace(/\s/g, '');
  const m = /^([-+]?\d*\.?\d+)([-+]\d+)$/.exec(t);
  return m === null ? Number(t) : Number(m[1]) * 10 ** Number(m[2]);
}
const hkOff = hkTable.points.map((pt) => {
  const v = pt.values as Record<string, string | null>;
  const rho = hkTable.constants.rho0_kg_per_m3 * 10 ** pt.logRho;
  const e = read(v['E/RT']) * rGas * pt.T;
  const p = read(v.Z) * rho * rGas * pt.T;
  return Math.abs(airTabled(e, rho).p / p - 1);
});
const hkSorted = [...hkOff].sort((a, b) => a - b);
const hkWorst = hkSorted[hkSorted.length - 1] ?? NaN;
const hkMedian = hkSorted[Math.floor(hkSorted.length / 2)] ?? NaN;
const hkPasses = hkWorst <= 0.05 && hkMedian <= 0.02;
console.log(
  `(1) Hilsenrath–Klein, 49 points: worst ${(hkWorst * 100).toFixed(2)} %, median ${(hkMedian * 100).toFixed(2)} % — ${hkPasses ? 'PASSES' : 'FAILS'}`
);

// (2) and (3) on the grid.
const minima = { gamma: Infinity, dpde: Infinity, c2: Infinity, fundamental: Infinity };
const where = { gamma: '', dpde: '', c2: '', fundamental: '' };
let fundamentalBeyond = Infinity;
let negativeBeyond = 0;
let derivTable = 0;
let derivTableWhere = '';
let derivJoined = 0;
let derivJoinedWhere = '';
let points = 0;
const H = 1e-6;
const derivOff = (
  g: { f: number; fY: number; fZ: number },
  at: (y: number, z: number) => { f: number },
  y: number,
  z: number
): number => {
  const fy = (at(y + H, z).f - at(y - H, z).f) / (2 * H);
  const fz = (at(y, z + H).f - at(y, z - H).f) / (2 * H);
  const onClampEnd = Math.abs(y + 7) < 1e-9 || Math.abs(y - 3) < 1e-9;
  const scale = Math.max(1, Math.abs(g.fY), Math.abs(g.fZ));
  return Math.max(onClampEnd ? 0 : Math.abs(fy - g.fY), Math.abs(fz - g.fZ)) / scale;
};
for (let iy = 0; iy < 1100; iy++) {
  const y = -7.495 + iy / 100;
  const top = airDataTop(Math.min(3, Math.max(-7, y)));
  const foot = gilmoreBand(Math.min(3, Math.max(-7, y))).zl - 0.05;
  let guess = Math.log(1e4);
  for (let iz = 0; iz <= 2974; iz++) {
    // Rule 1376 (b): never on a node of the 0.005 grid.
    const z = -0.4985 + iz / 500;
    points++;
    const rho = AIR_RHO0 * 10 ** y;
    const e = RT0 * 10 ** z;
    const g = airGammaTable(y, z);
    const s = airTabled(e, rho);
    const at = `Y ${y.toFixed(2)}, Z ${z.toFixed(3)}`;
    const eps = 1e-4;
    const de = (s.p / rho) * eps;
    const isClamped = (v: number): boolean => v < -7 || v > 3;
    const up = isClamped(Math.log10((rho * (1 + eps)) / AIR_RHO0)) === isClamped(y) ? 1 : 0;
    const down = isClamped(Math.log10((rho * (1 - eps)) / AIR_RHO0)) === isClamped(y) ? 1 : 0;
    const c = Math.sqrt(s.c2);
    const cPlus = up ? Math.sqrt(airTabled(e + de, rho * (1 + eps)).c2) : c;
    const cMinus = down ? Math.sqrt(airTabled(e - de, rho * (1 - eps)).c2) : c;
    const fundamental = 1 + (cPlus - cMinus) / ((up + down) * eps * c);
    const beyond = z > top;
    if (beyond) {
      if (!(fundamental > 0)) negativeBeyond++;
      fundamentalBeyond = Math.min(fundamentalBeyond, fundamental);
    }
    const checks: [keyof typeof minima, number][] = [
      ['gamma', g.f - 1],
      ['dpde', s.dpde / (g.f - 1)],
      ['c2', s.c2 / (e * g.f * (g.f - 1))],
      ...(beyond ? [] : [['fundamental', fundamental] as [keyof typeof minima, number]]),
    ];
    for (const [k, v] of checks)
      if (!(v >= minima[k])) {
        minima[k] = v;
        where[k] = at;
      }
    const offT = derivOff(g, airGammaTable, y, z);
    if (offT > derivTable) {
      derivTable = offT;
      derivTableWhere = at;
    }
    if (z > foot && y > -7 && y < 3) {
      const j = airGammaJoined(y, z, guess);
      if (Number.isFinite(j.x)) guess = j.x;
      const offJ = derivOff(j, (yy, zz) => airGammaJoined(yy, zz, guess), y, z);
      if (offJ > derivJoined) {
        derivJoined = offJ;
        derivJoinedWhere = at;
      }
    }
  }
}
const gridPasses = minima.gamma > 0 && minima.dpde > 0 && minima.c2 > 0 && minima.fundamental > 0;
const derivPasses = derivTable <= 1e-5 && derivJoined <= 1e-5;
console.log(
  `(2) ${String(points)} points: min γ̃ − 1 ${minima.gamma.toPrecision(4)} (${where.gamma}), min (∂p/∂e)/[ρ(γ̃ − 1)] ${minima.dpde.toPrecision(4)} (${where.dpde}), min c²/[eγ̃(γ̃ − 1)] ${minima.c2.toPrecision(4)} (${where.c2}), min 𝒢 at and below the data's top ${minima.fundamental.toPrecision(4)} (${where.fundamental}) — ${gridPasses ? 'PASSES' : 'FAILS'}; beyond it (not claimed) min 𝒢 ${fundamentalBeyond.toPrecision(4)}, 𝒢 ≤ 0 at ${String(negativeBeyond)} points`
);
console.log(
  `(3) derivatives against central differences: the table ${derivTable.toExponential(2)} (${derivTableWhere}), the joined function ${derivJoined.toExponential(2)} (${derivJoinedWhere}) — ${derivPasses ? 'PASSES' : 'FAILS'}`
);

// (4) The table against the joined function.
let tableGamma = 0;
let tableC2 = 0;
let tableWhere = '';
let seed = 20260928;
const random = (): number => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
for (let k = 0; k < 300_000; k++) {
  const y = -7 + 10 * random();
  const z = AIR_COLD_Z + (5.45 - AIR_COLD_Z) * random();
  const rho = AIR_RHO0 * 10 ** y;
  const e = RT0 * 10 ** z;
  const a = airGammaJoined(y, z);
  const c2a = e * ((a.f - 1) * (a.f + a.fZ / LN10) + a.fY / LN10);
  const b = airTabled(e, rho);
  const dg = Math.abs((b.gamma - 1) / (a.f - 1) - 1);
  const dc = Math.abs(b.c2 / c2a - 1);
  tableGamma = Math.max(tableGamma, dg);
  if (dc > tableC2) {
    tableC2 = dc;
    tableWhere = `Y ${y.toFixed(3)}, Z ${z.toFixed(3)}`;
  }
}
const tablePasses = tableGamma <= 2e-4 && tableC2 <= 0.005;
console.log(
  `(4) the table against the joined function: γ̃ − 1 within ${tableGamma.toExponential(2)}, c² within ${tableC2.toExponential(2)} (${tableWhere}) — ${tablePasses ? 'PASSES' : 'FAILS'}`
);

const passes = nodePasses && hkPasses && gridPasses && derivPasses && tablePasses;
console.log(
  `the joined equation of state ${passes ? 'PASSES' : 'FAILS'} (${String(gilmoreSkipped.length)} of his cells skipped)`
);
writeFileSync(
  'src/physics/validation/verifyAirEosJoined.json',
  `${JSON.stringify(
    {
      rule: '1361 (d), (f); 1362',
      nodes: { compared, differing, passes: nodePasses },
      hk: { worst: hkWorst, median: hkMedian, passes: hkPasses },
      grid: { points, minima, where, fundamentalBeyond, negativeBeyond, passes: gridPasses },
      derivatives: {
        table: derivTable,
        tableWhere: derivTableWhere,
        joined: derivJoined,
        joinedWhere: derivJoinedWhere,
        passes: derivPasses,
      },
      table: { gamma: tableGamma, c2: tableC2, where: tableWhere, passes: tablePasses },
      skipped: gilmoreSkipped,
      passes,
    },
    null,
    2
  )}\n`
);
