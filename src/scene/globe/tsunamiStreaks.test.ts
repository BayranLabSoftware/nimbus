import { describe, expect, it } from 'vitest';
import { arrivalDirection, streakLonStride, type ArrivalGrid } from './tsunamiStreaks.js';

const RAD = Math.PI / 180;

/** Great-circle distance, in radians, between two points given in degrees. */
function arc(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const s1 = Math.sin(((lat2 - lat1) * RAD) / 2);
  const s2 = Math.sin(((lon2 - lon1) * RAD) / 2);
  const h = s1 * s1 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * s2 * s2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The compass bearing from point 1 to point 2, degrees. */
function bearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dl = (lon2 - lon1) * RAD;
  const y = Math.sin(dl) * Math.cos(lat2 * RAD);
  const x =
    Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) -
    Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos(dl);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

/** A wave spreading at one speed from a source: its arrival time is the
 *  distance, on the globe's own grid (−85 … 85 by −180 … 180, columns about
 *  twice as wide in degrees as rows are tall). */
function spreadingFrom(srcLat: number, srcLon: number, n = 513): ArrivalGrid {
  const arrivalTimes = new Float32Array(n * n);
  for (let i = 0; i < n; i++) {
    const lat = 85 - (i / (n - 1)) * 170;
    for (let j = 0; j < n; j++) {
      const lon = -180 + (j / (n - 1)) * 360;
      arrivalTimes[i * n + j] = arc(srcLat, srcLon, lat, lon) * 1e4;
    }
  }
  return { arrivalTimes, nLat: n, nLon: n, minLat: -85, maxLat: 85, minLon: -180, maxLon: 180 };
}

/** The smallest angle between two compass bearings, degrees. */
const apart = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

describe('the tsunami’s streaks (B-130)', () => {
  const cases = [
    { name: 'at the equator', src: [-20, -20], at: [0, 0] },
    { name: 'at 60° N', src: [40, -30], at: [60, 10] },
    { name: 'at 80° N, the front running east', src: [80, 40], at: [80, 100] },
    { name: 'at 83° S', src: [-70, -120], at: [-83, -60] },
  ] as const;

  for (const c of cases) {
    it(`points the way the front moves ${c.name}`, () => {
      const grid = spreadingFrom(c.src[0], c.src[1]);
      const dir = arrivalDirection(grid, c.at[0], c.at[1]);
      const drawn = (Math.atan2(dir.east, dir.north) / RAD + 360) % 360;
      // Away from the source: the bearing to the source, turned about.
      const away = (bearing(c.at[0], c.at[1], c.src[0], c.src[1]) + 180) % 360;
      expect(apart(drawn, away)).toBeLessThan(3);
    });
  }

  it('was, per cell and not per metre, tens of degrees off towards the poles', () => {
    // Pre-fix: the gradient was read per grid cell, as if cells were square
    // on the ground. At 80° N a front running east-north-east was drawn
    // within a few degrees of north: the ring of ticks about the pole.
    const grid = spreadingFrom(80, 40);
    const n = grid.nLat;
    const i = Math.round(((n - 1) * (85 - 80)) / 170);
    const j = Math.round(((n - 1) * (100 + 180)) / 360);
    const t = (r: number, c: number): number => grid.arrivalTimes[r * n + c] ?? 0;
    const perRow = (t(i - 1, j) - t(i + 1, j)) / 2;
    const perColumn = (t(i, j + 1) - t(i, j - 1)) / 2;
    const old = (Math.atan2(perColumn, perRow) / RAD + 360) % 360;
    const away = (bearing(80, 100, 80, 40) + 180) % 360;
    expect(apart(old, away)).toBeGreaterThan(20);
    const dir = arrivalDirection(grid, 80, 100);
    expect(apart((Math.atan2(dir.east, dir.north) / RAD + 360) % 360, away)).toBeLessThan(3);
  });

  it('says nothing on the grid’s edge, on land, or where the wave never comes', () => {
    const grid = spreadingFrom(0, 0, 65);
    expect(arrivalDirection(grid, 85, 10)).toEqual({ east: 0, north: 0 });
    expect(arrivalDirection(grid, 10, 180)).toEqual({ east: 0, north: 0 });
    const dry = new Float32Array(grid.arrivalTimes as Float32Array);
    dry.fill(Number.POSITIVE_INFINITY);
    expect(arrivalDirection({ ...grid, arrivalTimes: dry }, 10, 10)).toEqual({ east: 0, north: 0 });
  });

  it('sows the streaks as far apart on the ground at 80° as at the equator', () => {
    expect(streakLonStride(0)).toBe(1);
    expect(streakLonStride(30)).toBe(1);
    expect(streakLonStride(60)).toBe(2);
    expect(streakLonStride(-60)).toBe(2);
    expect(streakLonStride(80)).toBe(6);
    expect(streakLonStride(83)).toBe(8);
    // The spacing on the ground, in equatorial steps: a whole stride rounds
    // it to within a third, never under 2/3 nor over 4/3, from the equator
    // to 84° — where a step in degrees alone would stand at a tenth.
    for (let lat = 0; lat <= 84; lat++) {
      const onGround = streakLonStride(lat) * Math.cos(lat * RAD);
      expect(onGround).toBeGreaterThan(0.66);
      expect(onGround).toBeLessThan(1.34);
    }
    expect(Math.cos(84 * RAD)).toBeLessThan(0.11);
  });
});
