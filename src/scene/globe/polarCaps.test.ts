import { describe, expect, it } from 'vitest';
import {
  POLAR_CAP_EDGE_LAT_DEG,
  POLAR_CAP_RGB,
  poleOf,
  polarRuns,
  tonedCapRgb,
  type LatLon,
} from './polarCaps.js';

describe('the polar discs (B-129)', () => {
  it('has its edge where the 590 km disc ends', () => {
    expect(POLAR_CAP_EDGE_LAT_DEG).toBeGreaterThan(84.6);
    expect(POLAR_CAP_EDGE_LAT_DEG).toBeLessThan(84.8);
    expect(poleOf(84)).toBeNull();
    expect(poleOf(86)).toBe('north');
    expect(poleOf(-86)).toBe('south');
  });

  it('finds no stretch on a line that stays on the globe’s own surface', () => {
    const line: LatLon[] = [];
    for (let lon = -180; lon <= 180; lon += 5) line.push({ latDeg: 60, lonDeg: lon });
    expect(polarRuns(line)).toEqual([]);
  });

  it('cuts a line over the pole at the disc’s edge, both ways', () => {
    // Along the meridian 20° E up to the pole and down the other side.
    const line: LatLon[] = [];
    for (let lat = 70; lat <= 90; lat += 2) line.push({ latDeg: lat, lonDeg: 20 });
    for (let lat = 88; lat >= 70; lat -= 2) line.push({ latDeg: lat, lonDeg: -160 });
    const runs = polarRuns(line);
    expect(runs.length).toBe(1);
    const run = runs[0];
    if (run === undefined) return;
    expect(run.pole).toBe('north');
    const first = run.points[0];
    const last = run.points[run.points.length - 1];
    expect(first?.latDeg).toBeCloseTo(POLAR_CAP_EDGE_LAT_DEG, 6);
    expect(first?.lonDeg).toBeCloseTo(20, 6);
    expect(last?.latDeg).toBeCloseTo(POLAR_CAP_EDGE_LAT_DEG, 6);
    expect(last?.lonDeg).toBeCloseTo(-160, 6);
    // Every point between them is on the disc.
    for (const p of run.points.slice(1, -1)) expect(poleOf(p.latDeg)).toBe('north');
    // 86, 88, 90, 88, 86 and the two crossings.
    expect(run.points.length).toBe(7);
  });

  it('keeps the two poles apart, and a stretch that begins on a disc', () => {
    const line: LatLon[] = [
      { latDeg: 88, lonDeg: 0 },
      { latDeg: 80, lonDeg: 0 },
      { latDeg: -80, lonDeg: 0 },
      { latDeg: -88, lonDeg: 0 },
      { latDeg: -89, lonDeg: 10 },
    ];
    const runs = polarRuns(line);
    expect(runs.map((r) => r.pole)).toEqual(['north', 'south']);
    expect(runs[0]?.points.length).toBe(2);
    expect(runs[0]?.points[1]?.latDeg).toBeCloseTo(POLAR_CAP_EDGE_LAT_DEG, 6);
    expect(runs[1]?.points[0]?.latDeg).toBeCloseTo(-POLAR_CAP_EDGE_LAT_DEG, 6);
    expect(runs[1]?.points.length).toBe(3);
  });
});

describe('the discs under the map’s tone (B-129)', () => {
  it('turn to a neutral grey, darker than their ice, under the map', () => {
    const [r, g, b] = tonedCapRgb({
      saturation: 0.06,
      contrast: 1.12,
      brightness: 0.62,
      gamma: 1.05,
    });
    // Grey: the three channels within one part in a hundred of one another.
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.01);
    // Darker than the ice (0.78–0.85), a mid grey.
    expect(r).toBeGreaterThan(0.45);
    expect(r).toBeLessThan(0.6);
    // The south's starts from the plateau's snow: lighter than the north's.
    const south = tonedCapRgb(
      { saturation: 0.06, contrast: 1.12, brightness: 0.62, gamma: 1.05 },
      'south'
    );
    expect(south[0]).toBeGreaterThan(r + 0.05);
    expect(south[0]).toBeLessThan(0.75);
  });

  it('are left as they are by a tone that changes nothing', () => {
    const same = tonedCapRgb({ saturation: 1, contrast: 1, brightness: 1, gamma: 1 });
    for (let c = 0; c < 3; c++) expect(same[c]).toBeCloseTo(POLAR_CAP_RGB[c] ?? 0, 12);
  });
});
