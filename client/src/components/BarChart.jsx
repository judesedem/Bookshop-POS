// Purpose: Lightweight responsive bar chart (no chart library). Supports one or two series,
// a value axis, hover/focus tooltips and an accessible table fallback for screen readers.

import { useMemo, useState } from 'react';
import { cx } from './ui.jsx';

/**
 * Pick a "nice" axis maximum and step for the value axis.
 *
 * @param {number} max - Largest value.
 * @returns {{ top: number, ticks: number[] }} Axis.
 */
function niceAxis(max) {
  if (max <= 0) return { top: 1, ticks: [0] };
  const rough = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ?? rough;
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  return { top, ticks };
}

/**
 * @param {{
 *   data: Array<{ label: string, sublabel?: string, values: number[], highlight?: boolean }>,
 *   series: Array<{ name: string, className?: string }>,
 *   formatValue: (v: number) => string,
 *   formatAxis?: (v: number) => string,
 *   height?: number,
 *   ariaLabel: string,
 * }} props - Chart props.
 * @returns {import('react').JSX.Element} Chart.
 */
export function BarChart({
  data,
  series,
  formatValue,
  formatAxis = formatValue,
  height = 220,
  ariaLabel,
  maxLabels = 14,
}) {
  const [active, setActive] = useState(null);
  const max = useMemo(() => Math.max(0, ...data.flatMap((d) => d.values)), [data]);
  const { top, ticks } = niceAxis(max);
  const labelEvery = Math.max(1, Math.ceil(data.length / maxLabels));

  return (
    <figure className="chart" aria-label={ariaLabel}>
      {series.length > 1 && (
        <figcaption className="chart-legend">
          {series.map((s, i) => (
            <span key={s.name} className="legend-item">
              <span className={cx('legend-swatch', s.className ?? `series-${i}`)} />
              {s.name}
            </span>
          ))}
        </figcaption>
      )}
      <div className="chart-area" style={{ height }}>
        <div className="chart-axis" aria-hidden>
          {[...ticks].reverse().map((t) => (
            <span key={t}>{formatAxis(t)}</span>
          ))}
        </div>
        <div className="chart-plot">
          <div className="chart-gridlines" aria-hidden>
            {ticks.map((t) => (
              <span key={t} style={{ bottom: `${(t / top) * 100}%` }} />
            ))}
          </div>
          <div className="chart-bars" onMouseLeave={() => setActive(null)}>
            {data.map((d, i) => (
              <button
                type="button"
                key={`${d.label}-${i}`}
                className={cx(
                  'chart-group',
                  d.highlight && 'is-highlight',
                  active === i && 'is-active',
                )}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                aria-label={`${d.sublabel ?? d.label}: ${series.map((s, j) => `${s.name} ${formatValue(d.values[j])}`).join(', ')}`}
              >
                {d.values.map((v, j) => (
                  <span
                    key={series[j].name}
                    className={cx('chart-bar', series[j].className ?? `series-${j}`)}
                    style={{ height: `${top > 0 ? (Math.max(0, v) / top) * 100 : 0}%` }}
                  />
                ))}
                {active === i && (
                  <span
                    className={cx('chart-tooltip', i > data.length / 2 && 'tooltip-left')}
                    role="tooltip"
                  >
                    <strong>{d.sublabel ?? d.label}</strong>
                    {series.map((s, j) => (
                      <span key={s.name}>
                        {s.name}: {formatValue(d.values[j])}
                      </span>
                    ))}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="chart-labels" aria-hidden>
        <span className="chart-axis-spacer" />
        <div className="chart-label-row">
          {data.map((d, i) => (
            <span key={`${d.label}-${i}`} className={cx(d.highlight && 'is-highlight')}>
              {i % labelEvery === 0 ? d.label : ''}
            </span>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>{ariaLabel}</caption>
        <thead>
          <tr>
            <th>Period</th>
            {series.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((d, i) => (
            <tr key={i}>
              <td>{d.sublabel ?? d.label}</td>
              {d.values.map((v, j) => (
                <td key={j}>{formatValue(v)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
