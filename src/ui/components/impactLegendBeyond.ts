import type { BeyondEdge } from '../../scene/globe/mapGrammarRules.js';

/**
 * B-131: what lies beyond an edge the globe draws, as one line the legend
 * prints in the open, next to the row that keys the edge.
 *
 * Rule 1029 gives every object drawn a card of five fields, and the fifth is
 * the meaning beyond its edge. The legend printed that field inside the card
 * alone, behind a disclosure triangle, so that with the cards closed the limit
 * of the model and the edge of a coloured field both read as where the effect
 * ends. The line is the card's field in the card's words (the heading
 * `card.beyond`, the meaning `beyond.<state>`): nothing new is said, it is
 * said where it is seen.
 *
 * Where nothing lies beyond (`notApplicable`: the hatching that runs to the
 * antipode, the crater's outline) there is no line; the card keeps the field.
 */
export function beyondEdgeLine(beyond: BeyondEdge, t: (key: string) => string): string | null {
  if (beyond === 'notApplicable') return null;
  return `${t('globe.impactMap.card.beyond')}: ${t(`globe.impactMap.beyond.${beyond}`)}`;
}
