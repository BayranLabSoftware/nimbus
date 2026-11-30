/**
 * The globe's two polar caps, in one place (B-129).
 *
 * The imagery and the terrain are both Web Mercator: past ±85.05° the globe
 * has no surface, and `Globe.tsx` closes each pole with a disc of its own,
 * drawn on the ellipsoid. Nothing clamped to the ground is drawn on those
 * discs — Cesium drapes ground geometry over the terrain alone — so a map
 * that reaches a pole says where it crosses the disc's edge, and draws that
 * part of itself free of the ground, just above the disc.
 */

/** The disc's radius along the surface: 85° → 90° is 556 km, and a margin
 *  that hides the terrain's own edge. */
export const POLAR_CAP_RADIUS_M = 590_000;

/** Cesium lays an ellipse out on the ellipsoid's greatest radius. */
const CAP_LAYOUT_RADIUS_M = 6_378_137;

/** The latitude of the disc's edge, degrees (84.70°). */
export const POLAR_CAP_EDGE_LAT_DEG =
  90 - ((POLAR_CAP_RADIUS_M / CAP_LAYOUT_RADIUS_M) * 180) / Math.PI;

export type Pole = 'north' | 'south';

/** The discs' entities on the globe. */
export const POLAR_CAP_ENTITY_ID: Record<Pole, string> = {
  north: 'polar-cap-north',
  south: 'polar-cap-south',
};

/** The discs' colour: dull pack ice (red, green, blue in 0 … 1). */
export const POLAR_CAP_RGB: readonly [number, number, number] = [
  0xc6 / 255,
  0xd1 / 255,
  0xd8 / 255,
];

/** What the imagery shows around each disc, which a disc under the map's
 *  tone starts from: dark-edged pack ice at the north, the plateau's snow at
 *  the south. */
const SURROUNDINGS_RGB: Record<Pole, readonly [number, number, number]> = {
  north: POLAR_CAP_RGB,
  south: [0.95, 0.96, 0.97],
};

/**
 * A disc's colour under a tone of the imagery — brightness, contrast,
 * saturation and gamma applied in the order the globe's shader applies them
 * to the imagery — so that a disc turns to the same grey as the map around
 * it when an impact's field is drawn over both.
 */
export function tonedCapRgb(
  tone: { saturation: number; contrast: number; brightness: number; gamma: number },
  pole: Pole = 'north'
): [number, number, number] {
  const lit = SURROUNDINGS_RGB[pole].map((c) => 0.5 + (c * tone.brightness - 0.5) * tone.contrast);
  const [r = 0, g = 0, b = 0] = lit;
  const luma = 0.2125 * r + 0.7154 * g + 0.0721 * b;
  const out = lit.map((c) =>
    Math.pow(Math.min(1, Math.max(0, luma + (c - luma) * tone.saturation)), 1 / tone.gamma)
  );
  return [out[0] ?? 0, out[1] ?? 0, out[2] ?? 0];
}

/** The discs' heights: the pack ice at sea level, the Antarctic plateau at
 *  its own, so that it does not sink under the terrain's edge. */
export const POLAR_CAP_HEIGHT_M: Record<Pole, number> = { north: 0, south: 2_700 };

/** How far above its disc a map's part is drawn: clear of the depth buffer's
 *  grain from orbit, nothing at the scale of a map that reaches a pole. */
export const POLAR_CAP_LIFT_M = 1_200;

/** The pole whose disc holds a latitude, or null on the globe's own surface. */
export function poleOf(latDeg: number): Pole | null {
  if (latDeg > POLAR_CAP_EDGE_LAT_DEG) return 'north';
  if (latDeg < -POLAR_CAP_EDGE_LAT_DEG) return 'south';
  return null;
}

export interface LatLon {
  latDeg: number;
  lonDeg: number;
}

/** The point of the short arc from `a` to `b` at fraction `t`, on the sphere. */
function along(a: LatLon, b: LatLon, t: number): LatLon {
  const rad = Math.PI / 180;
  const unit = (p: LatLon): [number, number, number] => {
    const c = Math.cos(p.latDeg * rad);
    return [c * Math.cos(p.lonDeg * rad), c * Math.sin(p.lonDeg * rad), Math.sin(p.latDeg * rad)];
  };
  const [ax, ay, az] = unit(a);
  const [bx, by, bz] = unit(b);
  const x = ax + (bx - ax) * t;
  const y = ay + (by - ay) * t;
  const z = az + (bz - az) * t;
  const n = Math.hypot(x, y, z) || 1;
  return { latDeg: Math.asin(z / n) / rad, lonDeg: Math.atan2(y, x) / rad };
}

/** Where the arc from `inside` (on a disc) to `outside` crosses that disc's
 *  edge, by bisection. */
function crossing(inside: LatLon, outside: LatLon, pole: Pole): LatLon {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (poleOf(along(inside, outside, mid).latDeg) === pole) lo = mid;
    else hi = mid;
  }
  return along(inside, outside, lo);
}

/**
 * The stretches of a line that lie on a polar disc, each begun and ended on
 * the disc's edge where the line crosses it — the parts a ground-clamped line
 * does not draw. The line is taken as given: a closed outline repeats its
 * first point at the end, and a stretch through that seam is returned as two.
 */
export function polarRuns(line: readonly LatLon[]): { pole: Pole; points: LatLon[] }[] {
  const runs: { pole: Pole; points: LatLon[] }[] = [];
  let run: { pole: Pole; points: LatLon[] } | null = null;
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    if (p === undefined) continue;
    const pole = poleOf(p.latDeg);
    const prev = i > 0 ? line[i - 1] : undefined;
    if (run !== null && pole !== run.pole) {
      // The line leaves the disc: close the stretch on the edge.
      const last = run.points[run.points.length - 1];
      if (last !== undefined) run.points.push(crossing(last, p, run.pole));
      runs.push(run);
      run = null;
    }
    if (pole !== null) {
      if (run === null) {
        run = { pole, points: [] };
        if (prev !== undefined) run.points.push(crossing(p, prev, pole));
      }
      run.points.push(p);
    }
  }
  if (run !== null) runs.push(run);
  return runs.filter((r) => r.points.length >= 2);
}
