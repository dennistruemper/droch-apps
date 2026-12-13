import { For, Show } from "solid-js";
import type { ChartGeometry } from "./chart.ts";

/** A goal's results per test day, with targets, skips, revisions and other variants. */
export function GoalChart(props: { geometry: ChartGeometry; name: string; variant: string }) {
  const geometry = () => props.geometry;

  return (
    <article>
      <svg
        class="chart"
        viewBox={`0 0 ${geometry().width} ${geometry().height}`}
        role="img"
        aria-label={`${props.name} results per test day`}
      >
        <For each={geometry().grid}>
          {(line) => (
            <>
              <line
                class="grid"
                x1={geometry().left}
                x2={geometry().width - geometry().right}
                y1={line.y}
                y2={line.y}
              />
              <text x={geometry().left - 4} y={line.y + 3} text-anchor="end">
                {line.label}
              </text>
            </>
          )}
        </For>
        <For each={geometry().months}>
          {(month) => (
            <text x={month.x} y={geometry().height - 8} text-anchor="start">
              {month.label}
            </text>
          )}
        </For>
        <line
          class="axis"
          x1={geometry().left}
          x2={geometry().width - geometry().right}
          y1={geometry().axis}
          y2={geometry().axis}
        />
        <line
          class="today"
          x1={geometry().today}
          x2={geometry().today}
          y1={geometry().upper - 6}
          y2={geometry().axis}
        />
        <text x={geometry().today} y={geometry().upper - 8} text-anchor="middle">
          today
        </text>
        <For each={geometry().revisions}>
          {(revision) => (
            <>
              <line
                class="rev"
                x1={revision.x}
                x2={revision.x}
                y1={geometry().upper + 8}
                y2={geometry().axis}
              />
              <text x={revision.x + 3} y={geometry().axis - 4}>
                {revision.label}
              </text>
            </>
          )}
        </For>
        <For each={geometry().series}>
          {(series) => (
            <>
              <Show when={series.target}>
                {(target) => (
                  <>
                    <line
                      class="tgt"
                      x1={target().x1}
                      x2={target().x2}
                      y1={target().y}
                      y2={target().y}
                    />
                    <text class="lbl" x={target().x2 - 2} y={target().y - 4} text-anchor="end">
                      {target().label}
                    </text>
                  </>
                )}
              </Show>
              <For each={series.lines}>
                {(points) => <polyline class={{ ln: true, alt: series.alt }} points={points} />}
              </For>
              <For each={series.skips}>
                {(skip) => (
                  <>
                    <path
                      d={`M${skip.x - 4} ${geometry().axis - 12}l8 8M${skip.x + 4} ${geometry().axis - 12}l-8 8`}
                      stroke="currentColor"
                      stroke-width="1.5"
                    />
                    <text x={skip.x} y={geometry().axis - 16} text-anchor="middle">
                      skipped
                    </text>
                  </>
                )}
              </For>
              <For each={series.points}>
                {(point) => (
                  <>
                    <Show
                      when={series.alt}
                      fallback={<circle class="pt" cx={point.x} cy={point.y} r="4" />}
                    >
                      <rect
                        class="pt alt"
                        x={point.x - 3.5}
                        y={point.y - 3.5}
                        width="7"
                        height="7"
                      />
                    </Show>
                    <text
                      class="lbl"
                      x={point.x}
                      y={point.y + (series.alt ? 14 : -8)}
                      text-anchor="middle"
                    >
                      {point.label}
                    </text>
                  </>
                )}
              </For>
            </>
          )}
        </For>
      </svg>
      <div class="legend">
        <span>
          <svg width="18" height="8" aria-hidden="true">
            <line x1="0" x2="18" y1="4" y2="4" stroke="currentColor" stroke-width="2" />
            <circle cx="9" cy="4" r="3" fill="currentColor" />
          </svg>
          {props.variant === "standard" ? "result" : props.variant}
        </span>
        <Show when={geometry().series.some((series) => series.alt)}>
          <span>
            <svg width="18" height="8" aria-hidden="true">
              <line x1="0" x2="18" y1="4" y2="4" stroke="currentColor" stroke-dasharray="3 2" />
              <rect x="6" y="1" width="6" height="6" fill="none" stroke="currentColor" />
            </svg>
            other variants
          </span>
        </Show>
        <span>
          <svg width="18" height="8" aria-hidden="true">
            <line x1="0" x2="18" y1="4" y2="4" stroke="currentColor" stroke-dasharray="2 3" />
          </svg>
          target
        </span>
        <Show when={geometry().revisions.length}>
          <span>
            <svg width="8" height="12" aria-hidden="true">
              <line x1="4" x2="4" y1="0" y2="12" stroke="currentColor" stroke-dasharray="1 2" />
            </svg>
            protocol revision
          </span>
        </Show>
      </div>
    </article>
  );
}
