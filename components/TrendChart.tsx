"use client";

import { useMemo, useState } from "react";
import type { DailyPoint } from "@/lib/usage";

type ChartMetric = "errorRatePct" | "avgP95Ms" | "costUsd" | "requests";

interface TrendChartProps {
  series: DailyPoint[];
  activeServiceLabel: string;
}

const METRIC_META: Record<
  ChartMetric,
  { label: string; stroke: string; fill: string; format: (v: number) => string }
> = {
  errorRatePct: {
    label: "Error Rate (%)",
    stroke: "#dc2626",
    fill: "rgba(220, 38, 38, 0.14)",
    format: (v) => `${v.toFixed(2)}%`,
  },
  avgP95Ms: {
    label: "Avg P95 Latency (ms)",
    stroke: "#d97706",
    fill: "rgba(217, 119, 6, 0.14)",
    format: (v) => `${Math.round(v)} ms`,
  },
  costUsd: {
    label: "Daily Spend ($)",
    stroke: "#2563eb",
    fill: "rgba(37, 99, 235, 0.14)",
    format: (v) => `$${v.toFixed(2)}`,
  },
  requests: {
    label: "Requests",
    stroke: "#059669",
    fill: "rgba(5, 150, 105, 0.14)",
    format: (v) => v.toLocaleString(),
  },
};

export function TrendChart({ series, activeServiceLabel }: TrendChartProps) {
  const [metric, setMetric] = useState<ChartMetric>("errorRatePct");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const meta = METRIC_META[metric];

  const chartData = useMemo(() => {
    const width = 760;
    const height = 220;
    const padLeft = 56;
    const padRight = 16;
    const padTop = 16;
    const padBottom = 32;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const values = series.map((pt) => {
      const val = pt[metric];
      return typeof val === "number" ? val : 0;
    });

    const maxVal = Math.max(...values, 1);
    const stepX = series.length > 1 ? plotW / (series.length - 1) : plotW;

    const points = series.map((pt, idx) => {
      const rawVal = pt[metric];
      const numericVal = typeof rawVal === "number" ? rawVal : 0;
      const x = padLeft + (series.length > 1 ? idx * stepX : plotW / 2);
      const y = padTop + plotH - (numericVal / maxVal) * plotH;
      return {
        x,
        y,
        date: pt.date,
        value: rawVal,
      };
    });

    const linePath = points
      .map((p, idx) => `${idx === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(" ");

    const areaPath =
      points.length > 1
        ? `${linePath} L${points[points.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)} L${points[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} Z`
        : "";

    return { width, height, padLeft, padTop, plotW, plotH, maxVal, points, linePath, areaPath };
  }, [series, metric]);

  const activePoint =
    hoveredIndex !== null && chartData.points[hoveredIndex]
      ? chartData.points[hoveredIndex]
      : chartData.points[chartData.points.length - 1] ?? null;

  return (
    <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-base font-semibold tracking-tight">
            30-Day Trend — {activeServiceLabel}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {activePoint ? (
              <>
                <span className="font-mono font-medium text-[var(--foreground)]">
                  {activePoint.date}
                </span>
                {": "}
                <span className="font-mono font-semibold text-[var(--foreground)]">
                  {activePoint.value !== null ? meta.format(activePoint.value) : "N/A"}
                </span>
                {hoveredIndex === null ? " (latest day)" : ""}
              </>
            ) : (
              "No data points match the active filters."
            )}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Chart metric selector">
          {(Object.keys(METRIC_META) as ChartMetric[]).map((key) => {
            const active = metric === key;
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => setMetric(key)}
                className={`min-h-9 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-[var(--surface-muted)] text-slate-700 hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {METRIC_META[key].label}
              </button>
            );
          })}
        </div>
      </div>

      {series.length === 0 ? (
        <div className="flex h-48 items-center justify-center rounded-lg border border-dashed border-[var(--border)] text-sm text-slate-500">
          Adjust filters to view daily trend points.
        </div>
      ) : (
        <figure className="m-0">
          <svg
            role="img"
            aria-label={`${meta.label} daily trend for ${activeServiceLabel}`}
            viewBox={`0 0 ${chartData.width} ${chartData.height}`}
            className="block w-full h-auto overflow-visible"
            onMouseLeave={() => setHoveredIndex(null)}
          >
            {/* Horizontal grid lines (0%, 50%, 100%) */}
            {[0, 0.5, 1].map((ratio) => {
              const y = chartData.padTop + chartData.plotH * (1 - ratio);
              const val = chartData.maxVal * ratio;
              return (
                <g key={ratio}>
                  <line
                    x1={chartData.padLeft}
                    y1={y}
                    x2={chartData.padLeft + chartData.plotW}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={0.12}
                    strokeDasharray={ratio === 0 ? undefined : "4 4"}
                  />
                  <text
                    x={chartData.padLeft - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="currentColor"
                    opacity={0.65}
                    className="font-mono"
                  >
                    {metric === "requests"
                      ? val >= 1000
                        ? `${Math.round(val / 1000)}k`
                        : Math.round(val)
                      : metric === "costUsd"
                        ? `$${Math.round(val)}`
                        : metric === "errorRatePct"
                          ? `${val.toFixed(1)}%`
                          : Math.round(val)}
                  </text>
                </g>
              );
            })}

            {chartData.areaPath ? (
              <path d={chartData.areaPath} fill={meta.fill} />
            ) : null}

            <path
              d={chartData.linePath}
              fill="none"
              stroke={meta.stroke}
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            />

            {/* X-axis first, middle, last date labels */}
            {chartData.points.length > 0 &&
              [
                0,
                Math.floor((chartData.points.length - 1) / 2),
                chartData.points.length - 1,
              ]
                .filter((v, idx, arr) => arr.indexOf(v) === idx)
                .map((idx) => {
                  const p = chartData.points[idx];
                  return (
                    <text
                      key={p.date}
                      x={p.x}
                      y={chartData.height - 8}
                      textAnchor={
                        idx === 0
                          ? "start"
                          : idx === chartData.points.length - 1
                            ? "end"
                            : "middle"
                      }
                      fontSize="11"
                      fill="currentColor"
                      opacity={0.65}
                      className="font-mono"
                    >
                      {p.date.slice(5)}
                    </text>
                  );
                })}

            {/* Interactive hit targets & dots */}
            {chartData.points.map((p, idx) => {
              const isHighlighted = hoveredIndex === idx;
              return (
                <g key={p.date}>
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={isHighlighted ? 5 : 2.5}
                    fill={meta.stroke}
                    opacity={isHighlighted || chartData.points.length <= 10 ? 1 : 0.7}
                  />
                  <rect
                    x={p.x - 12}
                    y={chartData.padTop}
                    width={24}
                    height={chartData.plotH}
                    fill="transparent"
                    className="cursor-crosshair"
                    onMouseEnter={() => setHoveredIndex(idx)}
                  />
                </g>
              );
            })}
          </svg>
          <figcaption className="sr-only">
            Daily {meta.label} across {series.length} days from {series[0]?.date} to{" "}
            {series[series.length - 1]?.date}.
          </figcaption>
        </figure>
      )}
    </section>
  );
}
