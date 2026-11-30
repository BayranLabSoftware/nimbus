import { describe, expect, it } from 'vitest';
import en from '../../i18n/locales/en.json';
import it_ from '../../i18n/locales/it.json';
import { beyondEdgeLine } from './impactLegendBeyond.js';

/** A `t` over one locale's file, its keys by dots: enough for fixed strings. */
function tOf(dict: unknown): (key: string) => string {
  return (key) => {
    let at: unknown = dict;
    for (const part of key.split('.')) {
      at = (at as Record<string, unknown> | undefined)?.[part];
    }
    if (typeof at !== 'string') throw new Error(`no string at ${key}`);
    return at;
  };
}

describe('the legend’s line beyond the edge (B-131)', () => {
  it('says in the card’s own words what lies past an edge', () => {
    const t = tOf(en);
    expect(beyondEdgeLine('notModelled', t)).toBe('Beyond the edge: not modelled');
    expect(beyondEdgeLine('belowThreshold', t)).toBe(
      'Beyond the edge: below the display threshold: the model goes on giving values'
    );
    expect(beyondEdgeLine('computedZero', t)).toBe('Beyond the edge: computed zero');
  });

  it('says it in the language of the legend', () => {
    const t = tOf(it_);
    expect(beyondEdgeLine('notModelled', t)).toBe('Oltre il bordo: non modellato');
    expect(beyondEdgeLine('belowThreshold', t)).toBe(
      'Oltre il bordo: sotto la soglia di visualizzazione: il modello continua a dare valori'
    );
  });

  it('prints no line where nothing lies beyond', () => {
    // An object with no outside (the hatching that runs to the antipode, the
    // crater's outline) keeps the field in its card and adds no line of noise.
    expect(beyondEdgeLine('notApplicable', tOf(en))).toBeNull();
  });
});
