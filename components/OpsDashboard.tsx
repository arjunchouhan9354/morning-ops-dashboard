"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { HealthStatus, ServiceMetric, UsageAnalysis } from "@/lib/usage";
import { TrendChart } from "./TrendChart";

type SortKey =
  | "service"
  | "requests"
  | "errorRatePct"
  | "errorRateDeltaPct"
  | "avgP95Ms"
  | "costUsd";
type SortDir = "ascending" | "descending";

interface OpsDashboardProps {
  initialData: UsageAnalysis;
}

const STATUS_BADGE: Record<
  HealthStatus,
  { label: string; className: string }
> = {
  critical: {
    label: "Critical",
    className:
      "bg-red-100 text-red-800 border-red-300 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800",
  },
  warning: {
    label: "Watch",
    className:
      "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800",
  },
  healthy: {
    label: "Healthy",
    className:
      "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800",
  },
};

function formatDelta(value: number | null, suffix: string): string {
  if (value === null) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value}${suffix}`;
}

export function OpsDashboard({ initialData }: OpsDashboardProps) {
  const [data, setData] = useState<UsageAnalysis>(initialData);
  const [service, setService] = useState<string>("all");
  const [from, setFrom] = useState<string>(initialData.availableBounds.minDate ?? "");
  const [to, setTo] = useState<string>(initialData.availableBounds.maxDate ?? "");
  const [query, setQuery] = useState<string>("");
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [showQuality, setShowQuality] = useState<boolean>(false);
  const [showAllRows, setShowAllRows] = useState<boolean>(false);

  const [sortKey, setSortKey] = useState<SortKey>("errorRatePct");
  const [sortDir, setSortDir] = useState<SortDir>("descending");
  const [sortAnnouncement, setSortAnnouncement] = useState<string>("");

  const isFirstRender = useRef(true);
  const serviceCaptionId = useId();
  const dailyCaptionId = useId();

  const collator = useMemo(
    () => new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }),
    []
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    if (from && to && from > to) {
      setApiError("Start date must be on or before end date.");
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setIsLoading(true);
      setApiError(null);
      try {
        const params = new URLSearchParams();
        if (service && service !== "all") params.set("service", service);
        if (from) params.set("from", from);
        if (to) params.set("to", to);
        if (query.trim()) params.set("q", query.trim());

        const res = await fetch(`/api/usage?${params.toString()}`, {
          signal: controller.signal,
        });
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body.error ?? "Failed to load usage telemetry.");
        }
        setData(body as UsageAnalysis);
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setApiError((err as Error).message);
        }
      } finally {
        setIsLoading(false);
      }
    }, 150);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [service, from, to, query]);

  const sortedServices = useMemo(() => {
    const copy = [...data.services];
    const factor = sortDir === "ascending" ? 1 : -1;
    copy.sort((a, b) => {
      if (sortKey === "service") {
        return factor * collator.compare(a.service, b.service);
      }
      const valA = a[sortKey] ?? (sortDir === "ascending" ? Number.MAX_SAFE_INTEGER : -Number.MAX_SAFE_INTEGER);
      const valB = b[sortKey] ?? (sortDir === "ascending" ? Number.MAX_SAFE_INTEGER : -Number.MAX_SAFE_INTEGER);
      return factor * (valA - valB);
    });
    return copy;
  }, [data.services, sortKey, sortDir, collator]);

  function handleSort(nextKey: SortKey, columnLabel: string) {
    const nextDir: SortDir =
      sortKey === nextKey
        ? sortDir === "ascending"
          ? "descending"
          : "ascending"
        : nextKey === "service"
          ? "ascending"
          : "descending";
    setSortKey(nextKey);
    setSortDir(nextDir);
    setSortAnnouncement(
      `Sorted by ${columnLabel}, ${nextDir}, ${data.services.length} rows`
    );
  }

  function resetFilters() {
    setService("all");
    setFrom(initialData.availableBounds.minDate ?? "");
    setTo(initialData.availableBounds.maxDate ?? "");
    setQuery("");
    setApiError(null);
  }

  const hasActiveFilters =
    service !== "all" ||
    from !== (initialData.availableBounds.minDate ?? "") ||
    to !== (initialData.availableBounds.maxDate ?? "") ||
    query.trim() !== "";

  const totalQualityIssues =
    data.quality.duplicatesRemoved.length +
    data.quality.normalizedNames.length +
    data.quality.nullLatencyRecords.length +
    data.quality.negativeCostRecords.length +
    data.quality.collisionWarnings.length +
    (data.quality.reorderedRows ? 1 : 0);

  const visibleRows = showAllRows ? data.rows : data.rows.slice(0, 24);
  const activeServiceLabel = service === "all" ? "All Services" : service;

  return (
    <div className="min-h-screen flex flex-col">
      <a
        href="#ops-main"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-lg"
      >
        Skip to main content
      </a>

      <header className="border-b border-[var(--border)] bg-[var(--surface)]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">
                Morning Ops Brief
              </h1>
              <span className="rounded-full border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-0.5 font-mono text-xs">
                {data.summary.dateRange.min ?? "—"} → {data.summary.dateRange.max ?? "—"}
              </span>
              {isLoading ? (
                <span className="text-xs text-slate-500" aria-live="polite">
                  Refreshing…
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              30-day reliability, latency, and spend snapshot across{" "}
              {data.availableServices.length} production services.
            </p>
          </div>

          <button
            type="button"
            aria-expanded={showQuality}
            onClick={() => setShowQuality((v) => !v)}
            className="min-h-10 inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3.5 py-2 text-xs font-medium hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
          >
            <span>Data Quality Audit</span>
            <span className="rounded-full bg-blue-600 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
              {totalQualityIssues} handled
            </span>
          </button>
        </div>
      </header>

      <main id="ops-main" tabIndex={-1} className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6">
        {/* Data quality drawer */}
        {showQuality ? (
          <section
            aria-label="Data quality fixes applied"
            className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 text-sm dark:border-blue-900 dark:bg-blue-950/30"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <h2 className="font-semibold text-blue-950 dark:text-blue-200">
                Telemetry Sanitization Summary ({data.quality.rawCount} raw →{" "}
                {data.quality.cleanCount} clean rows)
              </h2>
              <button
                type="button"
                onClick={() => setShowQuality(false)}
                className="min-h-8 rounded px-2 text-xs font-medium text-blue-800 hover:bg-blue-100 dark:text-blue-300 dark:hover:bg-blue-900 cursor-pointer"
              >
                Hide
              </button>
            </div>
            <ul className="grid gap-1.5 text-xs text-slate-700 dark:text-slate-300 sm:grid-cols-2">
              <li>
                <strong>Exact duplicates removed:</strong>{" "}
                {data.quality.duplicatesRemoved.length > 0
                  ? data.quality.duplicatesRemoved
                      .map((d) => `${d.service} (${d.date})`)
                      .join(", ")
                  : "None"}
              </li>
              <li>
                <strong>Null P95 latencies excluded from averages:</strong>{" "}
                {data.quality.nullLatencyRecords.length > 0
                  ? data.quality.nullLatencyRecords
                      .map((d) => `${d.service} (${d.date})`)
                      .join(", ")
                  : "None"}
              </li>
              <li>
                <strong>Negative spend clamped/excluded:</strong>{" "}
                {data.quality.negativeCostRecords.length > 0
                  ? data.quality.negativeCostRecords
                      .map((d) => `${d.service} on ${d.date} ($${d.rawCostUsd})`)
                      .join(", ")
                  : "None"}
              </li>
              <li>
                <strong>Service casing normalized:</strong>{" "}
                {data.quality.normalizedNames.length > 0
                  ? data.quality.normalizedNames
                      .map((d) => `"${d.original}" → "${d.normalized}" (${d.date})`)
                      .join(", ")
                  : "None"}
              </li>
              <li>
                <strong>Chronological order fixed:</strong>{" "}
                {data.quality.reorderedRows ? "Yes (sorted by date ascending)" : "Already sorted"}
              </li>
              <li>
                <strong>Same-day collision flags:</strong>{" "}
                {data.quality.collisionWarnings.length > 0
                  ? data.quality.collisionWarnings.map((w) => w.note).join("; ")
                  : "None"}
              </li>
            </ul>
          </section>
        ) : null}

        {/* Morning Brief: Auto-detected service degradation & latency alerts */}
        {data.alerts.length > 0 ? (
          <section aria-label="Automated morning alerts" className="space-y-2.5">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Needs Attention First
            </h2>
            <div className="grid gap-3 md:grid-cols-2">
              {data.alerts.map((alert) => {
                const isCritical = alert.severity === "critical";
                return (
                  <div
                    key={alert.id}
                    className={`flex flex-col justify-between gap-3 rounded-xl border p-4 ${
                      isCritical
                        ? "border-red-300 bg-red-50/80 dark:border-red-900 dark:bg-red-950/30"
                        : "border-amber-300 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/30"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                            isCritical
                              ? STATUS_BADGE.critical.className
                              : STATUS_BADGE.warning.className
                          }`}
                        >
                          {isCritical ? "Critical Trend" : "High Latency"}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setService(service === alert.service ? "all" : alert.service)
                          }
                          className="min-h-8 rounded-lg border border-current/20 bg-white/70 px-2.5 py-1 text-xs font-medium hover:bg-white dark:bg-slate-900/60 dark:hover:bg-slate-900 cursor-pointer"
                        >
                          {service === alert.service
                            ? "Show all services"
                            : `Inspect ${alert.service}`}
                        </button>
                      </div>
                      <h3 className="mt-2 font-semibold text-[var(--foreground)]">
                        {alert.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {alert.detail}
                      </p>
                    </div>
                    <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      Next step: {alert.recommendation}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Filter Controls */}
        <section
          aria-label="Filter telemetry"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4"
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
            <div>
              <label
                htmlFor="service-filter"
                className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Service
              </label>
              <select
                id="service-filter"
                value={service}
                onChange={(e) => setService(e.target.value)}
                className="min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
              >
                <option value="all">All services ({data.availableServices.length})</option>
                {data.availableServices.map((svc) => (
                  <option key={svc} value={svc}>
                    {svc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="date-from"
                className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                From date
              </label>
              <input
                id="date-from"
                type="date"
                value={from}
                min={initialData.availableBounds.minDate ?? undefined}
                max={to || (initialData.availableBounds.maxDate ?? undefined)}
                onChange={(e) => setFrom(e.target.value)}
                className="min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="date-to"
                className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                To date
              </label>
              <input
                id="date-to"
                type="date"
                value={to}
                min={from || (initialData.availableBounds.minDate ?? undefined)}
                max={initialData.availableBounds.maxDate ?? undefined}
                onChange={(e) => setTo(e.target.value)}
                className="min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 font-mono text-sm"
              />
            </div>

            <div>
              <label
                htmlFor="search-filter"
                className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Search service, region, or date
              </label>
              <input
                id="search-filter"
                type="search"
                value={query}
                placeholder="e.g. ap-south-1 or search"
                onChange={(e) => setQuery(e.target.value)}
                className="min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm"
              />
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetFilters}
                disabled={!hasActiveFilters}
                className="min-h-10 w-full rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-4 py-2 text-sm font-medium transition-opacity disabled:opacity-45 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer disabled:cursor-not-allowed"
              >
                Reset filters
              </button>
            </div>
          </div>

          {apiError ? (
            <p role="alert" className="mt-3 text-xs font-medium text-red-600 dark:text-red-400">
              {apiError}
            </p>
          ) : null}
        </section>

        {/* Decision KPI Cards */}
        <section aria-label="Key operational metrics">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <article className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Overall Error Rate
              </p>
              <p
                className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
                  data.summary.errorRatePct >= 1.0
                    ? "text-red-600 dark:text-red-400"
                    : "text-[var(--foreground)]"
                }`}
              >
                {data.summary.errorRatePct.toFixed(2)}%
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-mono font-medium">
                  {data.summary.totalErrors.toLocaleString()}
                </span>{" "}
                failed requests
              </p>
            </article>

            <article className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Avg P95 Latency
              </p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {data.summary.avgP95Ms !== null ? `${data.summary.avgP95Ms} ms` : "—"}
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                {data.summary.maxP95Ms !== null && data.summary.maxP95Context
                  ? `Peak ${data.summary.maxP95Ms} ms (${data.summary.maxP95Context.service} on ${data.summary.maxP95Context.date})`
                  : "No valid latency readings"}
              </p>
            </article>

            <article className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Total Spend
              </p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
                ${data.summary.totalCostUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                <span className="font-mono font-medium">
                  ${data.summary.costPerMillionRequests.toFixed(2)}
                </span>{" "}
                per 1M requests
              </p>
            </article>

            <article className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Traffic Volume
              </p>
              <p className="mt-2 font-mono text-2xl font-bold tabular-nums">
                {data.summary.totalRequests.toLocaleString()}
              </p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Across {data.summary.serviceCount} services · {data.summary.recordCount} records
              </p>
            </article>
          </div>
        </section>

        {/* Trend Chart */}
        <TrendChart series={data.dailySeries} activeServiceLabel={activeServiceLabel} />

        {/* Service Health Breakdown Table */}
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-tight">
                Service Health & Cost Breakdown
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Click column headers to sort. 7d Δ compares the latest 7 days against the prior 7 days.
              </p>
            </div>
            {service !== "all" ? (
              <button
                type="button"
                onClick={() => setService("all")}
                className="min-h-9 rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--surface-muted)] cursor-pointer"
              >
                Clear service filter ({service})
              </button>
            ) : null}
          </div>

          <div role="status" className="sr-status">
            {sortAnnouncement}
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={serviceCaptionId}
            className="table-wrapper rounded-lg border border-[var(--border)]"
          >
            <table className="ops-table ops-table-responsive text-sm">
              <caption id={serviceCaptionId} className="sr-only">
                Service health, error rate, 7-day trend, latency, and spend breakdown
              </caption>
              <thead>
                <tr className="border-b border-[var(--border)] text-xs uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <th
                    scope="col"
                    aria-sort={sortKey === "service" ? sortDir : undefined}
                    className="border-b border-[var(--border)]"
                  >
                    <button
                      type="button"
                      aria-description="Sortable"
                      onClick={() => handleSort("service", "Service")}
                    >
                      <span>Service</span>
                      <span aria-hidden="true" className="text-[10px] opacity-60">
                        {sortKey === "service" ? (sortDir === "ascending" ? "▲" : "▼") : "⇅"}
                      </span>
                    </button>
                  </th>
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2 text-left font-semibold">
                    Status
                  </th>
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2 text-left font-semibold">
                    Region
                  </th>
                  <th
                    scope="col"
                    aria-sort={sortKey === "requests" ? sortDir : undefined}
                    className="border-b border-[var(--border)]"
                  >
                    <button
                      type="button"
                      aria-description="Sortable"
                      onClick={() => handleSort("requests", "Requests")}
                    >
                      <span>Requests</span>
                      <span aria-hidden="true" className="text-[10px] opacity-60">
                        {sortKey === "requests" ? (sortDir === "ascending" ? "▲" : "▼") : "⇅"}
                      </span>
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={sortKey === "errorRatePct" ? sortDir : undefined}
                    className="border-b border-[var(--border)]"
                  >
                    <button
                      type="button"
                      aria-description="Sortable"
                      onClick={() => handleSort("errorRatePct", "Error Rate")}
                    >
                      <span>Error Rate</span>
                      <span aria-hidden="true" className="text-[10px] opacity-60">
                        {sortKey === "errorRatePct" ? (sortDir === "ascending" ? "▲" : "▼") : "⇅"}
                      </span>
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={sortKey === "errorRateDeltaPct" ? sortDir : undefined}
                    className="border-b border-[var(--border)]"
                  >
                    <button
                      type="button"
                      aria-description="Sortable"
                      onClick={() => handleSort("errorRateDeltaPct", "7d Error Delta")}
                    >
                      <span>7d Err Δ</span>
                      <span aria-hidden="true" className="text-[10px] opacity-60">
                        {sortKey === "errorRateDeltaPct"
                          ? sortDir === "ascending"
                            ? "▲"
                            : "▼"
                          : "⇅"}
                      </span>
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={sortKey === "avgP95Ms" ? sortDir : undefined}
                    className="border-b border-[var(--border)]"
                  >
                    <button
                      type="button"
                      aria-description="Sortable"
                      onClick={() => handleSort("avgP95Ms", "Avg P95 Latency")}
                    >
                      <span>Avg P95</span>
                      <span aria-hidden="true" className="text-[10px] opacity-60">
                        {sortKey === "avgP95Ms" ? (sortDir === "ascending" ? "▲" : "▼") : "⇅"}
                      </span>
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={sortKey === "costUsd" ? sortDir : undefined}
                    className="border-b border-[var(--border)]"
                  >
                    <button
                      type="button"
                      aria-description="Sortable"
                      onClick={() => handleSort("costUsd", "Spend")}
                    >
                      <span>Spend</span>
                      <span aria-hidden="true" className="text-[10px] opacity-60">
                        {sortKey === "costUsd" ? (sortDir === "ascending" ? "▲" : "▼") : "⇅"}
                      </span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedServices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      No services match the current filters.
                    </td>
                  </tr>
                ) : (
                  sortedServices.map((svc: ServiceMetric) => {
                    const badge = STATUS_BADGE[svc.status];
                    const isSelected = service === svc.service;
                    return (
                      <tr key={svc.service} className="border-b border-[var(--border)] last:border-b-0">
                        <th scope="row" className="px-3 py-2.5 text-left font-mono text-xs font-semibold">
                          <button
                            type="button"
                            onClick={() => setService(isSelected ? "all" : svc.service)}
                            aria-pressed={isSelected}
                            className="min-h-8 inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-left hover:bg-[var(--surface-muted)] cursor-pointer"
                          >
                            <span>{svc.service}</span>
                            {isSelected ? (
                              <span className="text-[10px] font-sans font-normal text-blue-600 dark:text-blue-400">
                                (filtered)
                              </span>
                            ) : null}
                          </button>
                        </th>
                        <td data-label="Status" className="px-3 py-2.5">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                        </td>
                        <td data-label="Region" className="px-3 py-2.5 font-mono text-xs text-slate-600 dark:text-slate-300">
                          {svc.region}
                        </td>
                        <td data-label="Requests" className="px-3 py-2.5 font-mono text-xs tabular-nums">
                          {svc.requests.toLocaleString()}
                        </td>
                        <td
                          data-label="Error Rate"
                          className={`px-3 py-2.5 font-mono text-xs font-semibold tabular-nums ${
                            svc.errorRatePct >= 1.5
                              ? "text-red-600 dark:text-red-400"
                              : ""
                          }`}
                        >
                          {svc.errorRatePct.toFixed(2)}%
                        </td>
                        <td
                          data-label="7d Err Δ"
                          className={`px-3 py-2.5 font-mono text-xs tabular-nums ${
                            (svc.errorRateDeltaPct ?? 0) >= 0.5
                              ? "font-semibold text-red-600 dark:text-red-400"
                              : "text-slate-600 dark:text-slate-400"
                          }`}
                        >
                          {formatDelta(svc.errorRateDeltaPct, " pts")}
                        </td>
                        <td data-label="Avg P95" className="px-3 py-2.5 font-mono text-xs tabular-nums">
                          {svc.avgP95Ms !== null ? `${svc.avgP95Ms} ms` : "—"}
                        </td>
                        <td data-label="Spend" className="px-3 py-2.5 font-mono text-xs tabular-nums">
                          ${svc.costUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Daily Telemetry Log */}
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-tight">
                Cleaned Daily Telemetry Log
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Showing {visibleRows.length} of {data.rows.length} sanitized records (chronological order).
              </p>
            </div>
            {data.rows.length > 24 ? (
              <button
                type="button"
                onClick={() => setShowAllRows((v) => !v)}
                className="min-h-9 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs font-medium hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
              >
                {showAllRows ? "Show recent 24 rows" : `Show all ${data.rows.length} rows`}
              </button>
            ) : null}
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby={dailyCaptionId}
            className="table-wrapper max-h-[420px] rounded-lg border border-[var(--border)]"
          >
            <table className="ops-table text-xs">
              <caption id={dailyCaptionId} className="sr-only">
                Daily service telemetry rows with sanitized values and anomaly flags
              </caption>
              <thead>
                <tr className="border-b border-[var(--border)] text-left uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2.5 font-semibold">
                    Date
                  </th>
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2.5 font-semibold">
                    Service
                  </th>
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2.5 font-semibold">
                    Region
                  </th>
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2.5 font-semibold text-right">
                    Requests
                  </th>
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2.5 font-semibold text-right">
                    Errors
                  </th>
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2.5 font-semibold text-right">
                    Err %
                  </th>
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2.5 font-semibold text-right">
                    P95 (ms)
                  </th>
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2.5 font-semibold text-right">
                    Cost ($)
                  </th>
                  <th scope="col" className="border-b border-[var(--border)] px-3 py-2.5 font-semibold">
                    Data Notes
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-slate-500">
                      No daily records match the current filters.
                    </td>
                  </tr>
                ) : (
                  visibleRows.map((row) => (
                    <tr key={row.id} className="border-b border-[var(--border)] last:border-b-0">
                      <th scope="row" className="px-3 py-2 text-left font-mono font-medium whitespace-nowrap">
                        {row.date}
                      </th>
                      <td className="px-3 py-2 font-mono">{row.service}</td>
                      <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-400">
                        {row.region}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {row.requests.toLocaleString()}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {row.errors.toLocaleString()}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums ${
                          row.errorRatePct >= 1.5
                            ? "font-semibold text-red-600 dark:text-red-400"
                            : ""
                        }`}
                      >
                        {row.errorRatePct.toFixed(2)}%
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {row.p95_ms !== null ? row.p95_ms : <span className="text-amber-600">null</span>}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {row.cost_usd !== null ? (
                          `$${row.cost_usd.toFixed(2)}`
                        ) : (
                          <span className="text-red-600" title={`Raw value: ${row.rawCostUsd}`}>
                            excluded
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                        {row.flags.length > 0 ? (
                          <span className="inline-block rounded bg-amber-100 px-1.5 py-0.5 text-[11px] text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                            {row.flags.join(" · ")}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
}
