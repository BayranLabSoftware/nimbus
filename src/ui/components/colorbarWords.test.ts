import { describe, expect, it } from 'vitest';
import { foldMarkWords } from './colorbarWords.js';

describe('the colour bar’s words (B-132)', () => {
  it('moves a threshold’s last clause down to the line of its reach', () => {
    expect(foldMarkWords('20 · Tempesta di fuoco · edifici in fiamme', '1598 km')).toEqual({
      label: '20 · Tempesta di fuoco',
      detail: 'edifici in fiamme · 1598 km',
    });
    expect(foldMarkWords("11 · Accensione · prende fuoco l'esca", '1605 km')).toEqual({
      label: '11 · Accensione',
      detail: "prende fuoco l'esca · 1605 km",
    });
  });

  it('drops no word and adds none', () => {
    const label = '1 psi · nearly all windows broken';
    const detail = '7,422 km · wind 57 km/h';
    const folded = foldMarkWords(label, detail);
    expect(`${folded.label} · ${folded.detail}`).toBe(`${label} · ${detail}`);
  });

  it('leaves alone words with no clause to move', () => {
    expect(foldMarkWords('Intensità VIII', '120 km')).toEqual({
      label: 'Intensità VIII',
      detail: '120 km',
    });
  });
});
