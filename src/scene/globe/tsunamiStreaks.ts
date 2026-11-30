/**
 * The tsunami's streaks — the short comets that say which way the wave runs
 * (B-130): where they point, and how thickly they are sown.
 *
 * A streak points along the gradient of the arrival time, the way the front
 * moves. The arrival times live on a latitude–longitude grid whose cells are
 * not square on the ground: a column is narrower than a row is tall by the
 * cosine of the latitude, and by whatever the grid's own spacings are. The
 * gradient is therefore taken per metre, not per cell — per cell, a front
 * running east at 83° N was drawn running almost due north.
 */

export interface ArrivalGrid {
  arrivalTimes: ArrayLike<number>;
  nLat: number;
  nLon: number;
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

/**
 * The direction the front moves at (lat, lon): the arrival time's gradient
 * on the ground, east and north (any common unit — only the direction is
 * read). Zero where it cannot be told: on the grid's edge, on land, or where
 * the wave never comes. Rows run from the north; a missing neighbour leaves
 * a one-sided difference.
 */
export function arrivalDirection(
  grid: ArrivalGrid,
  lat: number,
  lon: number
): { east: number; north: number } {
  const { arrivalTimes, nLat, nLon } = grid;
  const i = Math.round(((nLat - 1) * (grid.maxLat - lat)) / (grid.maxLat - grid.minLat));
  const j = Math.round(((nLon - 1) * (lon - grid.minLon)) / (grid.maxLon - grid.minLon));
  if (i <= 0 || i >= nLat - 1 || j <= 0 || j >= nLon - 1) return { east: 0, north: 0 };
  const at = (r: number, c: number): number =>
    arrivalTimes[r * nLon + c] ?? Number.POSITIVE_INFINITY;
  const tC = at(i, j);
  if (!Number.isFinite(tC)) return { east: 0, north: 0 };
  const tN = at(i - 1, j);
  const tS = at(i + 1, j);
  const tE = at(i, j + 1);
  const tW = at(i, j - 1);
  // Per cell first, as the grid gives them.
  let perRow = 0;
  if (Number.isFinite(tN) && Number.isFinite(tS)) perRow = (tN - tS) / 2;
  else if (Number.isFinite(tN)) perRow = tN - tC;
  else if (Number.isFinite(tS)) perRow = tC - tS;
  let perColumn = 0;
  if (Number.isFinite(tE) && Number.isFinite(tW)) perColumn = (tE - tW) / 2;
  else if (Number.isFinite(tE)) perColumn = tE - tC;
  else if (Number.isFinite(tW)) perColumn = tC - tW;
  // Then per unit of ground: a row is `rowDeg` of latitude tall, a column
  // `columnDeg` of longitude wide, and a degree of longitude is shorter than
  // one of latitude by the cosine of the row's own latitude.
  const rowDeg = (grid.maxLat - grid.minLat) / (nLat - 1);
  const columnDeg = (grid.maxLon - grid.minLon) / (nLon - 1);
  const rowLat = grid.maxLat - i * rowDeg;
  const cosLat = Math.max(Math.cos((rowLat * Math.PI) / 180), 1e-6);
  return { north: perRow / rowDeg, east: perColumn / (columnDeg * cosLat) };
}

/**
 * How many of a row's seeds to step over at a latitude, so that streaks sown
 * every so many degrees stand about as far apart on the ground at 80° as at
 * the equator: one in 1/cos(latitude), rounded. Sown at every step in degrees
 * they crowded towards the poles — eight times as thick at 83° — and their
 * density, which is read as the wave's height, said a height that was not
 * there.
 */
export function streakLonStride(latDeg: number): number {
  const cosLat = Math.cos((latDeg * Math.PI) / 180);
  if (!(cosLat > 1e-6)) return Number.POSITIVE_INFINITY;
  return Math.max(1, Math.round(1 / cosLat));
}
