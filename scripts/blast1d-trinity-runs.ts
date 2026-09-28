/**
 * Rules 1357 (b) and 1359 (`src/physics/validation/blastSolverRules.ts`):
 * Trinity's free-air burst on the one-dimensional solver, real air. The
 * site's air: the US 1976 atmosphere at 1.5 km (its pressure; the density
 * scaled by `rho` — ±5 % — at that pressure, the temperature moving). The
 * whole yield (`kt`, 4.184·10¹² J each) in a hot sphere of air at rest at
 * ambient density, radius `radius` m; probes one cell apart from 2 r_s to 150
 * m (the foot's ladder, rule 1359 (a)), where r_s is `rs` (the rule's least
 * radius, passed so that 1.5 r_s runs keep the same probes); runs until the
 * cell at 150 m has fallen below a third of its peak.
 *
 *   pnpm exec tsx scripts/blast1d-trinity-runs.ts <dr m> <radius m> <rs m> [kt] [rho]
 *
 * Writes scripts/tmp/blast1d-trinity/trinity-<dr>-<radius>-<kt>-<rho>.json.
 */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { BlastSolver1D } from '../src/physics/solvers/blast1d/solver.js';

const [drArg = '1', radiusArg = '20', rsArg = '20', ktArg = '24.8', rhoArg = '1'] =
  process.argv.slice(2);
const dr = Number(drArg);
const radius = Number(radiusArg);
const rs = Number(rsArg);
const kt = Number(ktArg);
const rhoScale = Number(rhoArg);
const W = kt * 4.184e12;

/** US 1976 at 1.5 km: the troposphere's lapse, g₀M/(R*L) = 5.25588. */
const T76 = 288.15 - 6.5 * 1.5;
const P_SITE = 101_325 * (T76 / 288.15) ** 5.255_877;
const RHO_SITE = (rhoScale * P_SITE) / (287.052_87 * T76);

const LENGTH = 260;
const LAST = 150;
const n = Math.round(LENGTH / dr);
const probes: number[] = [];
for (let r = 2 * rs; r <= LAST + 1e-9; r += dr) probes.push(Number(r.toFixed(9)));
const dir = 'scripts/tmp/blast1d-trinity';
mkdirSync(dir, { recursive: true });
const file = `${dir}/trinity-${drArg}-${radiusArg}-${ktArg}-${rhoArg}.json`;
if (existsSync(file)) {
  console.log(`${file} exists`);
  process.exit(0);
}

const solver = new BlastSolver1D({ n, dr }, { rho0: RHO_SITE, p0: P_SITE }, { eos: 'air', probes });
const put = solver.depositHotSphere(W, radius);
const i150 = Math.floor(LAST / dr - 0.5);
let beyond = 0;
const started = performance.now();
for (;;) {
  solver.step();
  if (solver.steps % 200 === 0) beyond = Math.max(beyond, solver.beyondEdgeEnergy() / W);
  // Rule 1359 (a): the cells around 150 m past a third of their peaks.
  const fallen = [i150, i150 + 1].every((i) => {
    const peak = solver.peak[i] ?? 0;
    return peak > 1e-4 * P_SITE && solver.pressure(i) - P_SITE < peak / 3;
  });
  if (fallen || solver.time > 1) break;
}
writeFileSync(
  file,
  JSON.stringify({
    rule: '1357 (b), 1359',
    dr,
    radius,
    rs,
    kt,
    rhoScale,
    air: { p: P_SITE, rho: RHO_SITE, T: T76 / rhoScale },
    energy: W,
    put,
    energyEnd: solver.excessEnergy(),
    steps: solver.steps,
    time: solver.time,
    fallbacks: solver.fallbacks,
    faceIterations: solver.faceIterations,
    beyondShareMax: beyond,
    probes: probes.map((r) => ({ r, ...solver.probe(r) })),
  })
);
console.log(
  `${file}: ${String(solver.steps)} steps, t ${(solver.time * 1e3).toFixed(1)} ms, ${((performance.now() - started) / 1000).toFixed(0)} s, beyond Z_h at most ${(beyond * 100).toFixed(3)} % of W, fall-backs ${String(solver.fallbacks)}`
);
