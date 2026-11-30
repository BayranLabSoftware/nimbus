import type { TFunction } from 'i18next';
import type { JSX } from 'react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImpactScenarioResult } from '../../physics/simulate.js';
import {
  absentImpactLayers,
  availableImpactLayers,
  BELOW_BAND_CSS,
  fixedImpactObjects,
  layoutColorbar,
  NOT_MODELLED_CSS,
  rampColor,
  resolveImpactLayer,
  type ColorbarSpec,
} from '../../scene/globe/impactFieldMap.js';
import type { ProvenanceCard } from '../../scene/globe/mapGrammarRules.js';
import { useAppStore } from '../../store/index.js';
import styles from './ImpactFieldLegend.module.css';
import { foldMarkWords } from './colorbarWords.js';
import { beyondEdgeLine } from './impactLegendBeyond.js';

/**
 * The legend of an impact's map (ROADMAP IMP-7b): which layer is drawn and
 * which others there are, its colour scale in its units with the model's
 * thresholds on it, what each threshold reaches, and what the map cannot
 * say. It reads the same layer the globe draws (`resolveImpactLayer`), so the
 * two cannot tell one scenario two ways.
 */
export function ImpactFieldLegend({ result }: { result: ImpactScenarioResult }): JSX.Element {
  const { t, i18n } = useTranslation();
  const layerId = useAppStore((s) => s.impactFieldLayer);
  const uncertaintyKey = useAppStore((s) => s.impactUncertaintyKey);
  const impactPreset = useAppStore((s) => s.impact.preset);
  const preset = impactPreset === 'CUSTOM' ? null : impactPreset;
  const setLayer = useAppStore((s) => s.setImpactFieldLayer);
  const setUncertaintyKey = useAppStore((s) => s.setImpactUncertaintyKey);
  const frontActive = useAppStore((s) => s.shockFrontActive);
  const waveMap = useAppStore((s) => s.waveMapKey);
  const waveUnpropagatedReachM = useAppStore((s) => s.waveUnpropagatedReachM);
  const language = i18n.language;

  const { layers, layer, absent, fixed } = useMemo(() => {
    const ctx = { t, language, uncertaintyKey, waveMap, waveUnpropagatedReachM, preset };
    return {
      layers: availableImpactLayers(result, ctx),
      layer: resolveImpactLayer(result, layerId, ctx),
      // Rule 1032 (c): a layer that draws nothing is never simply missing.
      absent: absentImpactLayers(result, ctx),
      // Rule 1216: the crater and the cavity, drawn on every layer.
      fixed: fixedImpactObjects(result, ctx),
    };
  }, [result, t, language, uncertaintyKey, layerId, waveMap, waveUnpropagatedReachM, preset]);
  // B-131: what lies past the field's own edge, said outside the card —
  // here when no row below keys an edge and says it there, once not twice.
  const layerBeyond =
    layer === null || layer.marks.some((m) => m.card.beyond !== 'notApplicable')
      ? null
      : beyondEdgeLine(layer.card.beyond, t);

  return (
    <section className={styles.map} data-testid="impact-field-legend">
      {layers.length === 0 && (
        // B-099: a scenario that ran and draws nothing on the ground is told so.
        <p className={styles.unit}>{t('globe.legend.noRings')}</p>
      )}
      <div className={styles.tabs} role="group" aria-label={t('globe.impactMap.tabsAria')}>
        {layers.map((l) => (
          <button
            key={l.id}
            type="button"
            aria-pressed={l.id === layer?.id}
            className={styles.tab}
            onClick={(): void => {
              setLayer(l.id);
            }}
            data-testid={`impact-layer-${l.id}`}
          >
            {l.tab}
          </button>
        ))}
      </div>
      {absent.length > 0 && (
        <div className={styles.absent} data-testid="impact-layers-absent">
          <p className={styles.absentHeading}>{t('globe.impactMap.absentHeading')}</p>
          <ul className={styles.absentList}>
            {absent.map((a) => (
              <li key={a.id} data-testid={`impact-layer-absent-${a.id}`} data-beyond={a.beyond}>
                <strong>{a.tab}</strong> — {a.why}
              </li>
            ))}
          </ul>
        </div>
      )}
      {layer !== null && (
        <>
          <div className={styles.head}>
            <h3 className={styles.title}>{layer.title}</h3>
            <p className={styles.unit}>{layer.unit}</p>
          </div>
          {/* Phase 1: what the layer's numbers can claim, above all it says. */}
          <p
            className={[
              styles.evidence,
              layer.evidence.klass === 'exploratory' ? styles.evidenceExploratory : '',
            ]
              .filter(Boolean)
              .join(' ')}
            data-testid="impact-layer-evidence"
            data-evidence-class={layer.evidence.klass}
          >
            <strong>{layer.evidence.label}.</strong> {layer.evidence.summary}
          </p>
          {/* Rule 1029: the layer's provenance card, five fixed fields. */}
          <details className={styles.card} data-testid="impact-layer-card" data-state={layer.state}>
            <summary>{t('globe.impactMap.card.heading')}</summary>
            <CardFields card={layer.card} t={t} />
          </details>
          {layerBeyond !== null && (
            <p
              className={styles.beyond}
              data-testid="impact-layer-beyond"
              data-beyond={layer.card.beyond}
            >
              {layerBeyond}
            </p>
          )}
          {layer.uncertainty !== undefined && (
            <div
              className={styles.chips}
              role="group"
              aria-label={t('globe.impactMap.thresholdAria')}
            >
              {layer.uncertainty.choices.map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className={styles.chip}
                  aria-pressed={c.key === layer.uncertainty?.selected?.key}
                  disabled={c.unavailable !== undefined}
                  title={c.unavailable}
                  onClick={(): void => {
                    setUncertaintyKey(c.key);
                  }}
                  data-testid={`impact-threshold-${c.key}`}
                >
                  {c.label}
                </button>
              ))}
            </div>
          )}
          {layer.colorbar !== null && <Colorbar spec={layer.colorbar} />}
          {layer.categories.length > 0 && (
            <ul className={styles.categories}>
              {layer.categories.map((c) => (
                <li key={c.label} className={styles.category}>
                  <span
                    className={[
                      styles.swatch,
                      c.hatched ? styles.hatched : '',
                      c.shape !== undefined ? styles[c.shape] : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    style={{
                      backgroundColor: c.hatched || c.shape === 'dashed' ? undefined : c.color,
                      color: c.color,
                    }}
                    data-shape={c.shape ?? 'area'}
                    aria-hidden="true"
                  />
                  <span>{c.label}</span>
                </li>
              ))}
            </ul>
          )}
          {layer.marks.length > 0 && (
            // Rule 1030: what the globe draws past the field's edge, each
            // with its own card (rule 1029).
            <ul className={styles.categories} data-testid="impact-layer-marks">
              {layer.marks.map((m) => (
                <li
                  key={m.id}
                  className={styles.category}
                  data-testid={`impact-mark-${m.id}`}
                  data-state={m.state}
                >
                  <span
                    className={[styles.swatch, styles[`mark-${m.state}`]].join(' ')}
                    style={{
                      color: m.state === 'notModelled' ? NOT_MODELLED_CSS : BELOW_BAND_CSS,
                    }}
                    aria-hidden="true"
                  />
                  <div>
                    <details className={styles.markCard}>
                      <summary>{m.label}</summary>
                      <CardFields card={m.card} t={t} />
                    </details>
                    <BeyondLine beyond={m.card.beyond} t={t} />
                  </div>
                </li>
              ))}
            </ul>
          )}
          <dl className={styles.notes}>
            {layer.notes.map((n) => (
              <div key={n.label} className={styles.note}>
                <dt>{n.label}</dt>
                <dd>{n.text}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      {fixed.length > 0 && (
        // Rule 1216: what the globe draws on every layer, each with its card.
        <div className={styles.absent} data-testid="impact-fixed-objects">
          <p className={styles.absentHeading}>{t('globe.impactMap.fixed.heading')}</p>
          <ul className={styles.categories}>
            {fixed.map((o) => (
              <li
                key={o.id}
                className={styles.category}
                data-testid={`impact-fixed-${o.id}`}
                data-state={o.card.state}
              >
                {/* The crater's dark disc and light rim, the cavity's blue
                    ring, as the globe draws them. */}
                <span
                  className={styles.swatch}
                  style={
                    o.id === 'crater'
                      ? { backgroundColor: '#050505', borderColor: '#F4F1EA' }
                      : { backgroundColor: 'transparent', borderColor: '#38BDF8', borderWidth: 2 }
                  }
                  aria-hidden="true"
                />
                <details className={styles.markCard}>
                  <summary>{o.label}</summary>
                  <CardFields card={o.card} t={t} />
                </details>
              </li>
            ))}
          </ul>
        </div>
      )}
      {frontActive && (
        // B-107: a row is a promise that something is drawn, so the front has
        // one only while it runs.
        <p className={styles.front} data-testid="impact-front-row">
          <span className={styles.frontSwatch} aria-hidden="true" />
          {t('globe.ringLabel.shockFront')}
        </p>
      )}
    </section>
  );
}

/** B-131: the card's fifth field, in the open under the row it belongs to. */
function BeyondLine({
  beyond,
  t,
}: {
  beyond: ProvenanceCard['beyond'];
  t: TFunction;
}): JSX.Element | null {
  const line = beyondEdgeLine(beyond, t);
  if (line === null) return null;
  return (
    <p className={styles.beyond} data-testid="impact-mark-beyond" data-beyond={beyond}>
      {line}
    </p>
  );
}

/** Rule 1029: a card's five fixed fields — the globe's legend's, and the
 *  panel's for the Coastal Deep Dive (rule 1212). */
export function CardFields({ card, t }: { card: ProvenanceCard; t: TFunction }): JSX.Element {
  return (
    <dl className={styles.notes} data-beyond={card.beyond}>
      {(
        [
          ['quantity', `${card.quantity} · ${card.unit}`],
          ['state', t(`globe.impactMap.state.${card.state}`)],
          ['source', card.source],
          ['extent', card.extent],
          ['beyond', t(`globe.impactMap.beyond.${card.beyond}`)],
        ] as const
      ).map(([key, value]) => (
        <div key={key} className={styles.note} data-card={key}>
          <dt>{t(`globe.impactMap.card.${key}`)}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The layer's colour scale, upright, its thresholds marked on it with what
 *  they mean and how far they reach, spread so that no two print over each
 *  other. */
function Colorbar({ spec }: { spec: ColorbarSpec }): JSX.Element {
  const gradientId = useId();
  const top = 8;
  const height = 176;
  const x = 8;
  const width = 12;
  const { ticks, marks } = layoutColorbar(spec, top, height, 26);
  const stops = Array.from({ length: 17 }, (_, i) => {
    const [r, g, b] = rampColor(spec.palette, 1 - i / 16);
    return (
      <stop
        key={i}
        offset={(i / 16).toFixed(4)}
        stopColor={`rgb(${Math.round(r).toString()},${Math.round(g).toString()},${Math.round(b).toString()})`}
      />
    );
  });
  const labelX = 104;
  const viewWidth = 280;
  // B-132: the words that were measured too long for their line, by their
  // text. A text's length in the drawing's units does not depend on how large
  // the drawing is shown, so a text once too long stays so and the set only
  // grows; it is measured again when the page's fonts arrive.
  const svgRef = useRef<SVGSVGElement>(null);
  const [tooLong, setTooLong] = useState<ReadonlySet<string>>(new Set());
  const [fontsTick, setFontsTick] = useState(0);
  useEffect(() => {
    let live = true;
    // jsdom has no `document.fonts`.
    const fonts = (document as { fonts?: FontFaceSet }).fonts;
    void fonts?.ready.then(() => {
      if (live) setFontsTick((n) => n + 1);
    });
    return (): void => {
      live = false;
    };
  }, []);
  useLayoutEffect(() => {
    const found: string[] = [];
    for (const el of svgRef.current?.querySelectorAll<SVGTextElement>('text[data-whole]') ?? []) {
      const whole = el.dataset.whole;
      if (whole === undefined || tooLong.has(whole)) continue;
      // jsdom draws nothing and has no lengths to give.
      if (typeof el.getComputedTextLength !== 'function') continue;
      if (labelX + el.getComputedTextLength() > viewWidth) found.push(whole);
    }
    if (found.length > 0) setTooLong((prev) => new Set([...prev, ...found]));
  }, [spec, tooLong, fontsTick]);
  return (
    <svg
      ref={svgRef}
      className={styles.colorbar}
      viewBox={`0 0 ${viewWidth.toString()} ${(top + height + 12).toString()}`}
      role="img"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          {stops}
        </linearGradient>
      </defs>
      <rect
        x={x}
        y={top}
        width={width}
        height={height}
        fill={`url(#${gradientId})`}
        stroke="rgba(255,255,255,0.3)"
      />
      {ticks.map(({ y, label }) => {
        return (
          <g key={label}>
            <line x1={x + width} x2={x + width + 4} y1={y} y2={y} stroke="#8a857c" />
            <text x={x + width + 7} y={y + 3.5} className={styles.tick}>
              {label}
            </text>
          </g>
        );
      })}
      {marks.map((m) => {
        const words = tooLong.has(m.label) ? foldMarkWords(m.label, m.detail) : m;
        return (
          <g key={`${m.label}-${m.detail}`}>
            <line
              x1={x - 3}
              x2={x + width + 3}
              y1={m.y}
              y2={m.y}
              stroke="#ffffff"
              strokeWidth={1.6}
            />
            <path
              d={`M${(x + width + 3).toString()},${m.y.toString()} L${(labelX - 12).toString()},${m.y.toString()} L${(labelX - 4).toString()},${m.ly.toString()}`}
              fill="none"
              stroke="rgba(255,255,255,0.35)"
            />
            <text x={labelX} y={m.ly - 1} className={styles.markLabel} data-whole={m.label}>
              {words.label}
            </text>
            <text x={labelX} y={m.ly + 11} className={styles.markDetail}>
              {words.detail}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
