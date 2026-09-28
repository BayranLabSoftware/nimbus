/**
 * Rule 1357 (c) (`src/physics/validation/blastSolverRules.ts`): the checks of
 * the transcription of Taylor 1950 II's Table 1 (the ball of fire's radius
 * against time), read from the page's image by one amanuensis, before the
 * judging script uses it — printing no value of the table:
 *   (1) each row against itself — log₁₀ t, log₁₀ R and 5/2 log₁₀ R as printed
 *       against t and R as printed, within the printed figures' rounding
 *       propagated (the units under the logarithms found from the rows: t in
 *       seconds or milliseconds, R in metres or centimetres);
 *   (2) against the PDF's text layer (its OCR, an independent reading), row
 *       by row and cell by cell: agreeing, garbled (the OCR's own glyph
 *       errors — a barred digit read «¥», a «1» read «l» — only the digits
 *       it did read compared), or disagreeing; log₁₀ t by its fraction only
 *       (the OCR reads the barred characteristic as it pleases; (1) checks
 *       the characteristic against t).
 * A cell failing (1) or disagreeing in (2) is to be read again from the page,
 * blind to its first reading; (3) that second reading (amanuense-T2.json,
 * the flagged rows whole) against the first, cell by cell.
 *
 *   pnpm exec tsx scripts/verify-taylor-transcription.ts
 *
 * Writes src/physics/validation/verifyTaylorTranscription.json (positions
 * and counts only).
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const HOME = process.env.HOME ?? '';
const T = JSON.parse(
  readFileSync(`${HOME}/Desktop/Nimbus-laboratorio/trascrizioni/taylor/amanuense-T.json`, 'utf8')
) as { pdf_page: number; columns: string[]; rows: string[][] };
const PDF = `${HOME}/Desktop/Nimbus-fonti/rspa.1950.0050.pdf`;

/** A printed decimal («·» the point); a digit carrying U+0305 is a negative
 *  characteristic (bar notation): «4̄·8» is −4 + 0.8. */
function printed(s: string): { value: number; half: number } {
  const bar = /^(\d)̅[·.](\d+)$/.exec(s.trim());
  if (bar !== null) {
    const frac = bar[2] ?? '';
    return {
      value: -Number(bar[1]) + Number(`0.${frac}`),
      half: 0.5 * 10 ** -frac.length,
    };
  }
  const m = /^(\d+)[·.](\d+)$/.exec(s.trim());
  if (m === null) return { value: NaN, half: NaN };
  const frac = m[2] ?? '';
  return { value: Number(`${m[1] ?? ''}.${frac}`), half: 0.5 * 10 ** -frac.length };
}

const col = (name: string): number => T.columns.indexOf(name);
const [ct, cr, clt, clr, c52] = ['t (msec.)', 'R (m.)', 'log₁₀ t', 'log₁₀ R', '5/2 log₁₀ R'].map(
  col
);
if ([ct, cr, clt, clr, c52].some((c) => c === undefined || c < 0))
  throw new Error('taylor: a column is missing');
const cell = (i: number, c: number | undefined): string => T.rows[i]?.[c ?? -1] ?? '';

// (1) Each row against itself; log₁₀ t tried with t in seconds and in ms.
const LOG10E = Math.log10(Math.E);
const within = (i: number, unit: number, rUnit = 1): boolean[] => {
  const t = printed(cell(i, ct));
  const r = printed(cell(i, cr));
  const lt = printed(cell(i, clt));
  const lr = printed(cell(i, clr));
  const l52 = printed(cell(i, c52));
  return [
    Math.abs(Math.log10(t.value * unit) - lt.value) <= (LOG10E * t.half) / t.value + lt.half,
    Math.abs(Math.log10(r.value * rUnit) - lr.value) <= (LOG10E * r.half) / r.value + lr.half,
    Math.abs(2.5 * lr.value - l52.value) <= 2.5 * lr.half + l52.half,
  ];
};
const rows = T.rows.length;
// Each unit by the most rows it fits.
const fits = (f: (i: number) => boolean): number =>
  Array.from({ length: rows }, (_, i) => f(i)).filter(Boolean).length;
const unit = [1e-3, 1].reduce((a, b) =>
  fits((i) => within(i, b)[0] === true) > fits((i) => within(i, a)[0] === true) ? b : a
);
const rUnit = [1, 100].reduce((a, b) =>
  fits((i) => within(i, 1, b)[1] === true) > fits((i) => within(i, 1, a)[1] === true) ? b : a
);
const selfFlags: { row: number; which: string }[] = [];
for (let i = 0; i < rows; i++) {
  const [a, b, c] = within(i, unit, rUnit);
  if (a !== true) selfFlags.push({ row: i + 1, which: 'log₁₀ t against t' });
  if (b !== true) selfFlags.push({ row: i + 1, which: 'log₁₀ R against R' });
  if (c !== true) selfFlags.push({ row: i + 1, which: '5/2 log₁₀ R against log₁₀ R' });
}

// (2) Against the text layer, row by row: the table's lines between its
// title and the text after it, five numeric tokens each.
const text = execFileSync('swift', ['scripts/pdf-page-text.swift', PDF, String(T.pdf_page)], {
  encoding: 'utf8',
});
const lines = text.split('\n');
const from = lines.findIndex((l) => /^Table\s+\S+\.\s+Radius/.test(l));
const ocrRows = lines
  .slice(from + 1)
  .map((l) => l.split(/\s+/).filter((tok) => /[0-9¥]/.test(tok)))
  .filter((toks) => toks.length === 5)
  .slice(0, rows);
if (ocrRows.length !== rows) throw new Error('taylor: the text layer has not the table rows');
const numeric = [ct, cr, clt, clr, c52];
const ocrFlags: { row: number; column: string; kind: 'garbled' | 'disagrees' }[] = [];
let agree = 0;
for (let i = 0; i < rows; i++)
  for (const [m, c] of numeric.entries()) {
    const ours = cell(i, c).replace(/\D/g, '');
    const raw = (ocrRows[i]?.[m] ?? '').replace(/^[^0-9¥a-zA-Z]+/, '');
    const garbled = /[^0-9\-*•.·]/.test(raw);
    // Garbled, or log₁₀ t (whose barred characteristic the OCR reads as it
    // pleases, and which (1) checks against t): only the fraction compared.
    const cmp =
      garbled || c === clt
        ? (raw.split(/[-*•.·]/)[1] ?? '') === (cell(i, c).split(/[·.]/)[1] ?? '').replace(/\D/g, '')
        : raw.replace(/\D/g, '') === ours;
    if (cmp && !garbled && c !== clt) agree++;
    else
      ocrFlags.push({
        row: i + 1,
        column: T.columns[c ?? 0] ?? '',
        kind: cmp ? 'garbled' : 'disagrees',
      });
  }
const disagree = ocrFlags.filter((f) => f.kind === 'disagrees');

// (3) The blind second reading of the flagged rows, when there is one.
const T2FILE = `${HOME}/Desktop/Nimbus-laboratorio/trascrizioni/taylor/amanuense-T2.json`;
const reread: { row: number; column: string; same: boolean }[] = [];
if (existsSync(T2FILE)) {
  const t2 = JSON.parse(readFileSync(T2FILE, 'utf8')) as { rows: Record<string, string[]> };
  for (const [key, cells] of Object.entries(t2.rows))
    for (const [m, c] of numeric.entries())
      reread.push({
        row: Number(key),
        column: T.columns[c ?? 0] ?? '',
        same:
          (cells[m] ?? '').normalize('NFC').replace(/\s/g, '') ===
          cell(Number(key) - 1, c)
            .normalize('NFC')
            .replace(/\s/g, ''),
      });
}

console.log(
  `rows ${String(rows)}; under the logarithms t in ${unit === 1 ? 'ms' : 's'}, R in ${rUnit === 1 ? 'm' : 'cm'}; (1) ${String(selfFlags.length)} flags; (2) ${String(agree)} of ${String(5 * rows)} cells agree, ${String(ocrFlags.length - disagree.length)} garbled but agreeing in what was read, ${String(disagree.length)} disagree`
);
for (const f of selfFlags) console.log(`  (1) row ${String(f.row)}: ${f.which}`);
for (const f of ocrFlags) console.log(`  (2) row ${String(f.row)}, ${f.column}: ${f.kind}`);
if (reread.length > 0)
  console.log(
    `(3) the second reading: ${String(reread.filter((x) => x.same).length)} of ${String(reread.length)} cells the same${reread
      .filter((x) => !x.same)
      .map((x) => `; row ${String(x.row)} ${x.column} DIFFERENT`)
      .join('')}`
  );
writeFileSync(
  'src/physics/validation/verifyTaylorTranscription.json',
  `${JSON.stringify(
    {
      rule: '1357 (c)',
      rows,
      logUnits: { t: unit === 1 ? 'ms' : 's', R: rUnit === 1 ? 'm' : 'cm' },
      selfFlags,
      agree,
      cells: 5 * rows,
      ocrFlags,
      reread,
    },
    null,
    2
  )}\n`
);
