import { describe, expect, it } from 'vitest';
import { airGammaBlended, airGammaJoined } from './airEos.js';
import data from './airEosGilmore.json';
import {
  GILMORE_Y_MAX,
  GILMORE_Y_MIN,
  gilmoreBand,
  gilmoreDataTop,
  gilmoreGamma,
  gilmoreZ,
} from './airGilmore.js';

/** Rules 1361–1364: Gilmore's air and its join to the blended fit. */

describe("Gilmore's air", () => {
  it('passes through every read cell (γ̃ − 1 = PV/E)', () => {
    let worst = 0;
    for (const [j, c] of data.columns.entries())
      for (const [i, t] of data.temperatures.entries()) {
        const pv = data.pvrt[i]?.[j];
        const er = data.ert[i]?.[j];
        if (typeof pv !== 'number' || typeof er !== 'number') continue;
        const y = GILMORE_Y_MIN + (c - (data.columns[0] ?? 0));
        const g = gilmoreGamma(y, gilmoreZ(y, t).z, Math.log(t));
        worst = Math.max(worst, Math.abs((g.f - 1) / (pv / er) - 1));
      }
    expect(worst).toBeLessThan(1e-10);
  });

  it('gives Z rising with T on every column (rule 1363 (c))', () => {
    for (let y = GILMORE_Y_MIN; y <= GILMORE_Y_MAX; y += 0.1) {
      let last = -Infinity;
      for (let x = Math.log(1e4); x <= Math.log(1e6); x += 0.01) {
        const z = gilmoreZ(y, Math.exp(x)).z;
        expect(z).toBeGreaterThan(last);
        last = z;
      }
    }
  });

  it('is the blended fit to the bit below the band, his air above it', () => {
    for (const y of [-6, -3, -1, 0, 0.5]) {
      const band = gilmoreBand(y);
      const below = band.zl - 0.001;
      const a = airGammaJoined(y, below);
      const b = airGammaBlended(y, below);
      expect([a.f, a.fY, a.fZ]).toEqual([b.f, b.fY, b.fZ]);
      const above = band.zu + 0.001;
      expect(airGammaJoined(y, above).f).toBe(gilmoreGamma(y, above).f);
    }
    // The band and Z_h's envelope are built on first use: seconds under the
    // CI's coverage, where the default 5 s were passed (rule 1383).
  }, 120_000);

  it('is C¹ across the band, the top row and the end columns', () => {
    const h = 1e-7;
    const jump = (y0: number, z0: number, dy: number, dz: number): number => {
      const lo = airGammaJoined(y0 - dy, z0 - dz);
      const hi = airGammaJoined(y0 + dy, z0 + dz);
      return Math.max(
        Math.abs(hi.f - lo.f),
        Math.abs(hi.fY - lo.fY) / Math.max(1, Math.abs(lo.fY)),
        Math.abs(hi.fZ - lo.fZ) / Math.max(1, Math.abs(lo.fZ))
      );
    };
    for (const y of [-5, -2, 0]) {
      const band = gilmoreBand(y);
      expect(jump(y, band.zl, 0, h)).toBeLessThan(1e-5);
      expect(jump(y, band.zu, 0, h)).toBeLessThan(1e-5);
      expect(jump(y, gilmoreDataTop(y), 0, h)).toBeLessThan(1e-5);
    }
    expect(jump(GILMORE_Y_MAX, 4, h, 0)).toBeLessThan(1e-4);
    expect(jump(GILMORE_Y_MIN, 4, h, 0)).toBeLessThan(1e-4);
  });
});
