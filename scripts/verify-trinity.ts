/**
 * Rule 1357 (c) (`src/physics/validation/blastSolverRules.ts`): Trinity
 * judged. Taylor 1950 II's Table 1 (t and R as printed, the transcription
 * checked by `scripts/verify-taylor-transcription.ts`) against the model's
 * R(t) — the free-air burst on the one-dimensional solver in the site's air
 * (`scripts/blast1d-trinity-runs.ts`), each grid's feet inverted linearly
 * between probes, converged from r_s/8, r_s/16, r_s/32 by rule 1256 (c) with
 * rule 1318 (d)'s band. Judged at every row with 3 r_s ≤ R ≤ 130 m:
 * |off| + band/R ≤ 2 %, a row whose printed logarithm disagrees with its
 * value with both readings (rule 1360 (b)). PASSES with 24.8 kt, the central air and r_s;
 * CONSISTENT if one set of the grid below brings every judged row within;
 * FAILS otherwise.
 *
 *   pnpm exec tsx scripts/verify-trinity.ts <rs m> [2d] [search] [fine]
 *
 * With '2d' (rules 1357 (b), 1359 (b): the ground test failed) the model is
 * the two-dimensional run with the ground, read on its axis; it writes
 * verifyTrinity2D.json.
 *
 * Missing runs are made (two at a time); writes
 * src/physics/validation/verifyTrinity.json ('Fine' appended with 'fine').
 */

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const rs = Number(process.argv[2]);
if (!(rs > 0)) throw new Error('trinity: r_s (m) is needed');
// Rule 1380 (d): with 'fine' the three finest of four grids, reported beside
// rule 1379's verdict.
const FINE = process.argv.includes('fine');
const DIVISORS = FINE ? [16, 32, 64] : [8, 16, 32];
const TOLERANCE = 0.02;
// Rule 1360 (c): the CONSISTENT search's grid.
const KT = [22.8, 23.8, 24.8, 25.8, 26.8];
const RHO = [0.95, 1, 1.05];
const SOURCE = [1, 1.25, 1.5];

const HOME = process.env.HOME ?? '';
const taylor = JSON.parse(
  readFileSync(`${HOME}/Desktop/Nimbus-laboratorio/trascrizioni/taylor/amanuense-T.json`, 'utf8')
) as { columns: string[]; rows: string[][] };
const ct = taylor.columns.indexOf('t (msec.)');
const cr = taylor.columns.indexOf('R (m.)');
const clt = taylor.columns.indexOf('log₁₀ t');
const clr = taylor.columns.indexOf('log₁₀ R');
/** A printed logarithm, a barred digit its negative characteristic. */
function logOf(s: string): number {
  const bar = /^(\d)\u0305[·.](\d+)$/.exec(s.trim());
  if (bar !== null) return -Number(bar[1]) + Number(`0.${bar[2] ?? ''}`);
  return Number(s.trim().replace('·', '.'));
}
// Rule 1360 (b): the rows whose logarithms disagree beyond the rounding
// (from the transcription's check) are judged with both readings.
const check = JSON.parse(
  readFileSync('src/physics/validation/verifyTaylorTranscription.json', 'utf8')
) as { selfFlags: { row: number; which: string }[] };
const flawed = (i: number, which: string): boolean =>
  check.selfFlags.some((f) => f.row === i + 1 && f.which.startsWith(which));
const points = taylor.rows.map((row, i) => {
  const t = Number((row[ct] ?? '').replace('·', '.')) * 1e-3;
  const R = Number((row[cr] ?? '').replace('·', '.'));
  const readings = [{ t, R }];
  if (flawed(i, 'log₁₀ t')) readings.push({ t: 10 ** logOf(row[clt] ?? ''), R });
  if (flawed(i, 'log₁₀ R')) readings.push({ t, R: 10 ** logOf(row[clr] ?? '') / 100 });
  return { t, R, readings };
});
if (points.some((p) => p.readings.some((x) => !(x.t > 0 && x.R > 0))))
  throw new Error('trinity: a row does not parse');

interface Set {
  kt: number;
  rho: number;
  source: number;
}
const fileOf = (dr: number, s: Set): string =>
  `scripts/tmp/blast1d-trinity/trinity-${String(dr)}-${String(s.source * rs)}-${String(s.kt)}-${String(s.rho)}.json`;
const argsOf = (dr: number, s: Set): string[] => [
  'exec',
  'tsx',
  'scripts/blast1d-trinity-runs.ts',
  String(dr),
  String(s.source * rs),
  String(rs),
  String(s.kt),
  String(s.rho),
];

/** Makes the missing runs of the sets, two at a time. */
async function make(sets: Set[]): Promise<void> {
  const queue = sets.flatMap((s) =>
    DIVISORS.map((k) => ({ dr: rs / k, s })).filter((x) => !existsSync(fileOf(x.dr, x.s)))
  );
  const worker = async (): Promise<void> => {
    for (let x = queue.shift(); x !== undefined; x = queue.shift()) {
      const job = x;
      await new Promise<void>((done, fail) => {
        const child = spawn('pnpm', argsOf(job.dr, job.s), { stdio: 'inherit' });
        child.on('exit', (code) => {
          if (code === 0) done();
          else fail(new Error(`trinity: a run failed (${String(code)})`));
        });
      });
    }
  };
  await Promise.all([worker(), worker()]);
}

/** Rule 1256 (c) with rule 1318 (d): value, band, order from three grids. */
function converge(v: number[]): { value: number; band: number; order: number | null } {
  const [r1, r2, r3] = v as [number, number, number];
  const d1 = r1 - r2;
  const d2 = r2 - r3;
  const p = d1 * d2 > 0 ? Math.log2(d1 / d2) : NaN;
  if (p >= 1) return { value: r3 + (r3 - r2) / (2 ** p - 1), band: 0, order: p };
  return {
    value: r3,
    band: Math.max(r1, r2, r3) - Math.min(r1, r2, r3),
    order: Number.isFinite(p) ? p : null,
  };
}

// Rules 1357 (b), 1359 (b): the ground test failed, so the two-dimensional
// run with the ground is the one judged — its axis column's feet (rule 1359
// (a)) as the probes; the central set's runs are the ground test's own.
const TWO_D = process.argv.includes('2d');
const HEIGHT = 30.5;
const fileOf2d = (dx: number, s: Set): string =>
  s.kt === 24.8 && s.rho === 1 && s.source === 1
    ? `scripts/tmp/blast2d-trinity/ground-${String(dx)}.json`
    : `scripts/tmp/blast2d-trinity/ground-${String(dx)}-${String(s.source * rs)}-${String(s.kt)}-${String(s.rho)}.json`;
async function make2d(sets: Set[]): Promise<void> {
  const { withGpuPage } = await import('./blast2d-gpu.js');
  const T76 = 288.15 - 6.5 * 1.5;
  const pSite = 101_325 * (T76 / 288.15) ** 5.255_877;
  for (const s of sets)
    for (const k of DIVISORS) {
      const dx = rs / k;
      const file = fileOf2d(dx, s);
      if (existsSync(file)) continue;
      const c = {
        atmosphere: { kind: 'uniform', rho0: (s.rho * pSite) / (287.052_87 * T76), p0: pSite },
        energy: s.kt * 4.184e12,
        height: HEIGHT,
        radius: s.source * rs,
        dx,
        rMax: 160 / 1.15,
        zMax: HEIGHT + 170,
        limiter: 'has',
        eos: 'air',
      };
      const out = await withGpuPage(async (page) =>
        page.evaluate(async ([cc, st]) => window.blast2dGpu?.axisFeet(cc as never, st), [
          c,
          150,
        ] as const)
      );
      writeFileSync(file, `${JSON.stringify(out)}\n`);
      console.log(`2D ${file} made`);
    }
}
function load(
  dx: number,
  s: Set
): {
  probes: { r: number; foot: number }[];
  beyondShareMax: number;
  fallbacks: number;
} {
  if (!TWO_D) {
    const one = JSON.parse(readFileSync(fileOf(dx, s), 'utf8')) as {
      probes: { r: number; foot: number | null }[];
      beyondShareMax: number;
      fallbacks: number;
    };
    // A foot never read is null in the file: not a time, never zero (rule 1382 (i)).
    return { ...one, probes: one.probes.map((p) => ({ r: p.r, foot: p.foot ?? NaN })) };
  }
  const two = JSON.parse(readFileSync(fileOf2d(dx, s), 'utf8')) as {
    distance: number[];
    foot: number[];
    limitedFaces?: number;
  };
  return {
    probes: two.distance.map((r, n) => ({ r, foot: two.foot[n] ?? NaN })),
    beyondShareMax: 0,
    fallbacks: two.limitedFaces ?? 0,
  };
}

function judge(s: Set) {
  const runs = DIVISORS.map((k) => load(rs / k, s));
  // R(t): the feet inverted, linear between probes.
  const radiusAt = (probes: { r: number; foot: number }[], t: number): number => {
    for (let m = 0; m + 1 < probes.length; m++) {
      const a = probes[m];
      const b = probes[m + 1];
      if (a !== undefined && b !== undefined && a.foot <= t && t <= b.foot)
        return a.r + ((b.r - a.r) * (t - a.foot)) / (b.foot - a.foot);
    }
    return NaN;
  };
  const rows = points.map((p) => {
    const judged = p.R >= 3 * rs && p.R <= 130;
    const each = p.readings.map((x) => {
      const conv = converge(runs.map((run) => radiusAt(run.probes, x.t)));
      const off = conv.value / x.R - 1;
      return { ...x, conv, off, within: Math.abs(off) + conv.band / x.R <= TOLERANCE };
    });
    const first = each[0];
    return {
      t: p.t,
      R: p.R,
      judged,
      model: first?.conv.value ?? NaN,
      band: first?.conv.band ?? NaN,
      order: first?.conv.order ?? null,
      off: first?.off ?? NaN,
      // Rule 1360 (b): within only if within with every reading.
      others: each.slice(1).map((x) => ({ t: x.t, R: x.R, off: x.off, within: x.within })),
      within: each.every((x) => x.within),
    };
  });
  return {
    set: s,
    rows,
    all: rows.filter((x) => x.judged).every((x) => x.within),
    beyondShareMax: Math.max(...runs.map((r) => r.beyondShareMax)),
    fallbacks: runs.map((r) => r.fallbacks),
  };
}

const central = { kt: 24.8, rho: 1, source: 1 };
if (TWO_D) await make2d([central]);
else await make([central]);
const main = judge(central);
const pct = (x: number): string => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(2)} %`;
for (const x of main.rows)
  console.log(
    `t ${(x.t * 1e3).toFixed(2)} ms: Taylor ${x.R.toFixed(1)} m, model ${x.model.toFixed(2)} m (band ${x.band.toFixed(2)}, order ${x.order?.toFixed(2) ?? '—'}): ${pct(x.off)}${x.others.map((o) => ` [its logarithm's reading: ${pct(o.off)}]`).join('')}${x.judged ? (x.within ? ' — within' : ' — BEYOND') : ' (not judged)'}`
  );
let verdict = main.all ? 'PASSES' : 'FAILS';
const consistent: Set[] = [];
if (!main.all) {
  const sets = KT.flatMap((kt) =>
    RHO.flatMap((rho) => SOURCE.map((source) => ({ kt, rho, source })))
  );
  // In two dimensions the search is 45 sets × 3 grids of GPU runs: made only
  // when asked ('search').
  if ((TWO_D || FINE) && !process.argv.includes('search'))
    console.log('CONSISTENT search not made (pass «search»)');
  else {
    if (TWO_D) await make2d(sets);
    else await make(sets);
    for (const s of sets) if (judge(s).all) consistent.push(s);
  }
  if (consistent.length > 0) verdict = 'CONSISTENT';
}
console.log(
  `Trinity ${verdict} (r_s ${rs.toFixed(2)} m; judged ${String(main.rows.filter((x) => x.judged).length)} rows; the energy beyond the edge at most ${(main.beyondShareMax * 100).toFixed(3)} % of W)${consistent.length > 0 ? `; sets within: ${consistent.map((s) => `${String(s.kt)} kt ρ×${String(s.rho)} ${String(s.source)} r_s`).join(', ')}` : ''}`
);
writeFileSync(
  TWO_D
    ? `src/physics/validation/verifyTrinity2D${FINE ? 'Fine' : ''}.json`
    : `src/physics/validation/verifyTrinity${FINE ? 'Fine' : ''}.json`,
  `${JSON.stringify({ rule: '1357 (c)', rs, divisors: DIVISORS, verdict, central: main, consistent }, null, 2)}\n`
);
