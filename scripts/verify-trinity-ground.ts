/**
 * Rules 1357 (b) and 1359 (`src/physics/validation/blastSolverRules.ts`):
 * Trinity's ground test. The burst 30.5 m above a rigid ground in the
 * two-dimensional solver (GPU, real air, the site's air, 24.8 kt, the source
 * r_s) read straight up along the axis, against the free-air
 * one-dimensional run on the same cell (`scripts/blast1d-trinity-runs.ts`):
 * at every axis cell with 3 r_s ≤ d ≤ 130 m, off = d / R₁(t₂) − 1, within 1 %
 * on each of the three grids r_s/8, r_s/16, r_s/32.
 *
 *   pnpm exec tsx scripts/verify-trinity-ground.ts <rs m> [grids]
 *
 * The GPU runs cached in scripts/tmp/blast2d-trinity/; writes
 * src/physics/validation/verifyTrinityGround.json.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { withGpuPage } from './blast2d-gpu.js';

const rs = Number(process.argv[2]);
if (!(rs > 0)) throw new Error('trinity ground: r_s (m) is needed');
const DIVISORS = (process.argv[3] ?? '8,16,32').split(',').map(Number);
const HEIGHT = 30.5;
const KT = 24.8;
const CACHE = 'scripts/tmp/blast2d-trinity';
mkdirSync(CACHE, { recursive: true });

// The site's air as the one-dimensional runs take it (US 1976 at 1.5 km).
const T76 = 288.15 - 6.5 * 1.5;
const P_SITE = 101_325 * (T76 / 288.15) ** 5.255_877;
const RHO_SITE = P_SITE / (287.052_87 * T76);

interface Axis {
  distance: number[];
  foot: number[];
  peak: number[];
  steps: number;
  seconds: number;
  newtonResiduals?: number;
  limitedFaces?: number;
}
async function axis(dx: number): Promise<Axis> {
  const file = `${CACHE}/ground-${String(dx)}.json`;
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as Axis;
  const c = {
    atmosphere: { kind: 'uniform', rho0: RHO_SITE, p0: P_SITE },
    energy: KT * 4.184e12,
    height: HEIGHT,
    radius: rs,
    dx,
    rMax: 160 / 1.15,
    zMax: HEIGHT + 170,
    limiter: 'has',
    eos: 'air',
  };
  const out = (await withGpuPage(async (page) =>
    page.evaluate(async ([cc, s]) => window.blast2dGpu?.axisFeet(cc as never, s), [c, 150] as const)
  )) as unknown as Axis;
  writeFileSync(file, `${JSON.stringify(out)}\n`);
  console.log(`${String(dx)} m: ${String(out.steps)} steps, ${out.seconds.toFixed(0)} s`);
  return out;
}

const rows = [];
let passes = true;
for (const k of DIVISORS) {
  const dx = rs / k;
  const two = await axis(dx);
  const oneFile = `scripts/tmp/blast1d-trinity/trinity-${String(dx)}-${String(rs)}-${String(KT)}-1.json`;
  if (!existsSync(oneFile))
    execFileSync(
      'pnpm',
      [
        'exec',
        'tsx',
        'scripts/blast1d-trinity-runs.ts',
        String(dx),
        String(rs),
        String(rs),
        String(KT),
        '1',
      ],
      { stdio: 'inherit' }
    );
  const one = JSON.parse(readFileSync(oneFile, 'utf8')) as {
    probes: { r: number; foot: number }[];
  };
  // R₁(t): the one-dimensional feet inverted, linear between probes.
  const r1 = (t: number): number => {
    const p = one.probes;
    for (let m = 0; m + 1 < p.length; m++) {
      const a = p[m];
      const b = p[m + 1];
      if (a !== undefined && b !== undefined && a.foot <= t && t <= b.foot)
        return a.r + ((b.r - a.r) * (t - a.foot)) / (b.foot - a.foot);
    }
    return NaN;
  };
  let worst = 0;
  for (const [n, d] of two.distance.entries()) {
    if (d < 3 * rs || d > 130) continue;
    const t = two.foot[n] ?? NaN;
    const off = d / r1(t) - 1;
    const within = Math.abs(off) <= 0.01;
    passes = passes && within;
    worst = Math.max(worst, Math.abs(off));
    rows.push({ dx, d, t, r1: r1(t), off, within });
  }
  console.log(
    `r_s/${String(k)} (${dx.toFixed(4)} m): straight up against free air within ${(worst * 100).toFixed(2)} % (Newton residuals ${String(two.newtonResiduals)})`
  );
}
console.log(`Trinity's ground test ${passes ? 'PASSES' : 'FAILS'}`);
if (DIVISORS.length === 3)
  writeFileSync(
    'src/physics/validation/verifyTrinityGround.json',
    `${JSON.stringify({ rule: '1357 (b), 1359', rs, divisors: DIVISORS, rows, passes }, null, 2)}\n`
  );
