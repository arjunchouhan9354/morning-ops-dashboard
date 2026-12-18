export interface RawUsageRecord {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number;
}

export interface CleanedUsageRecord {
  id: string;
  date: string;
  service: string;
  originalService: string;
  region: string;
  requests: number;
  errors: number;
  errorRatePct: number;
  p95_ms: number | null;
  cost_usd: number | null;
  rawCostUsd: number;
  flags: string[];
}

export interface DataQualityReport {
  rawCount: number;
  cleanCount: number;
  duplicatesRemoved: Array<{ date: string; service: string; region: string }>;
  normalizedNames: Array<{ date: string; original: string; normalized: string }>;
  nullLatencyRecords: Array<{ date: string; service: string }>;
  negativeCostRecords: Array<{ date: string; service: string; rawCostUsd: number }>;
  collisionWarnings: Array<{ date: string; service: string; count: number; note: string }>;
  reorderedRows: boolean;
}

export interface UsageFilters {
  service?: string;
  from?: string;
  to?: string;
  query?: string;
}

export interface UsageSummary {
  totalRequests: number;
  totalErrors: number;
  errorRatePct: number;
  avgP95Ms: number | null;
  maxP95Ms: number | null;
  maxP95Context: { service: string; date: string } | null;
  totalCostUsd: number;
  costPerMillionRequests: number;
  recordCount: number;
  serviceCount: number;
  dateRange: { min: string | null; max: string | null };
}

export type HealthStatus = "critical" | "warning" | "healthy";

export interface ServiceMetric {
  service: string;
  region: string;
  days: number;
  requests: number;
  errors: number;
  errorRatePct: number;
  avgP95Ms: number | null;
  maxP95Ms: number | null;
  costUsd: number;
  costPer1kRequests: number;
  recent7dErrorRatePct: number | null;
  prior7dErrorRatePct: number | null;
  errorRateDeltaPct: number | null;
  recent7dAvgP95Ms: number | null;
  prior7dAvgP95Ms: number | null;
  p95DeltaMs: number | null;
  status: HealthStatus;
}

export interface ServiceAlert {
  id: string;
  service: string;
  severity: "critical" | "warning";
  title: string;
  detail: string;
  recommendation: string;
}

export interface DailyPoint {
  date: string;
  requests: number;
  errors: number;
  errorRatePct: number;
  avgP95Ms: number | null;
  costUsd: number;
}

export interface UsageAnalysis {
  availableServices: string[];
  availableBounds: { minDate: string | null; maxDate: string | null };
  quality: DataQualityReport;
  summary: UsageSummary;
  services: ServiceMetric[];
  alerts: ServiceAlert[];
  dailySeries: DailyPoint[];
  rows: CleanedUsageRecord[];
}

function round(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((acc, val) => acc + val, 0) / values.length;
}

/**
 * Normalizes, deduplicates, sanitizes invalid values, and chronologically sorts
 * raw service telemetry while recording every data-quality intervention.
 */
export function cleanUsageRecords(rawRecords: RawUsageRecord[]): {
  records: CleanedUsageRecord[];
  quality: DataQualityReport;
} {
  const seenExact = new Set<string>();
  const duplicatesRemoved: DataQualityReport["duplicatesRemoved"] = [];
  const normalizedNames: DataQualityReport["normalizedNames"] = [];
  const nullLatencyRecords: DataQualityReport["nullLatencyRecords"] = [];
  const negativeCostRecords: DataQualityReport["negativeCostRecords"] = [];

  const cleaned: CleanedUsageRecord[] = [];
  let prevDate = "";
  let reorderedRows = false;

  for (let i = 0; i < rawRecords.length; i++) {
    const raw = rawRecords[i];
    if (!raw || typeof raw.date !== "string" || typeof raw.service !== "string") {
      continue;
    }

    const date = raw.date.trim();
    const originalService = raw.service;
    const service = raw.service.trim().toLowerCase();
    const region = (raw.region ?? "unknown").trim();

    if (prevDate && date.localeCompare(prevDate) < 0) {
      reorderedRows = true;
    }
    prevDate = date;

    const exactKey = [
      date,
      service,
      region,
      raw.requests,
      raw.errors,
      raw.p95_ms ?? "null",
      raw.cost_usd,
    ].join("|");

    if (seenExact.has(exactKey)) {
      duplicatesRemoved.push({ date, service, region });
      continue;
    }
    seenExact.add(exactKey);

    const flags: string[] = [];

    if (originalService !== service) {
      normalizedNames.push({ date, original: originalService, normalized: service });
      flags.push(`Normalized service name from "${originalService}"`);
    }

    const requests =
      typeof raw.requests === "number" && Number.isFinite(raw.requests) && raw.requests >= 0
        ? raw.requests
        : 0;
    const errors =
      typeof raw.errors === "number" && Number.isFinite(raw.errors) && raw.errors >= 0
        ? raw.errors
        : 0;

    let p95_ms: number | null = null;
    if (typeof raw.p95_ms === "number" && Number.isFinite(raw.p95_ms) && raw.p95_ms >= 0) {
      p95_ms = raw.p95_ms;
    } else {
      nullLatencyRecords.push({ date, service });
      flags.push("Missing p95_ms excluded from latency averages");
    }

    const rawCostUsd = typeof raw.cost_usd === "number" ? raw.cost_usd : 0;
    let cost_usd: number | null = null;
    if (typeof raw.cost_usd === "number" && Number.isFinite(raw.cost_usd) && raw.cost_usd >= 0) {
      cost_usd = raw.cost_usd;
    } else {
      negativeCostRecords.push({ date, service, rawCostUsd });
      flags.push(`Invalid negative cost (${rawCostUsd}) excluded from spend`);
    }

    const errorRatePct = requests > 0 ? round((errors / requests) * 100, 3) : 0;

    cleaned.push({
      id: `${date}-${service}-${region}-${i}`,
      date,
      service,
      originalService,
      region,
      requests,
      errors,
      errorRatePct,
      p95_ms,
      cost_usd,
      rawCostUsd,
      flags,
    });
  }

  cleaned.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service));

  // Detect non-identical same-(date, service) collisions (e.g., mislabeled telemetry).
  const byDateService = new Map<string, CleanedUsageRecord[]>();
  for (const row of cleaned) {
    const key = `${row.date}|${row.service}`;
    const list = byDateService.get(key) ?? [];
    list.push(row);
    byDateService.set(key, list);
  }

  const allServices = Array.from(new Set(cleaned.map((r) => r.service)));
  const collisionWarnings: DataQualityReport["collisionWarnings"] = [];

  for (const [key, group] of byDateService.entries()) {
    if (group.length > 1) {
      const [date, service] = key.split("|");
      const presentOnDate = new Set(
        cleaned.filter((r) => r.date === date).map((r) => r.service)
      );
      const missingServices = allServices.filter((s) => !presentOnDate.has(s));
      const missingNote =
        missingServices.length > 0
          ? ` (${missingServices.join(", ")} missing on ${date}; possible mislabeled telemetry)`
          : "";
      const note = `${group.length} records share ${service} on ${date}${missingNote}`;
      collisionWarnings.push({ date, service, count: group.length, note });
      for (const row of group) {
        row.flags.push(`Same-day collision: ${note}`);
      }
    }
  }

  return {
    records: cleaned,
    quality: {
      rawCount: rawRecords.length,
      cleanCount: cleaned.length,
      duplicatesRemoved,
      normalizedNames,
      nullLatencyRecords,
      negativeCostRecords,
      collisionWarnings,
      reorderedRows,
    },
  };
}

function computeWindowTrends(allRecords: CleanedUsageRecord[]) {
  const uniqueDates = Array.from(new Set(allRecords.map((r) => r.date))).sort();
  const recentDates = new Set(uniqueDates.slice(-7));
  const priorDates = new Set(uniqueDates.slice(-14, -7));

  const trendByService = new Map<
    string,
    {
      recent7dErrorRatePct: number | null;
      prior7dErrorRatePct: number | null;
      errorRateDeltaPct: number | null;
      recent7dAvgP95Ms: number | null;
      prior7dAvgP95Ms: number | null;
      p95DeltaMs: number | null;
    }
  >();

  const services = Array.from(new Set(allRecords.map((r) => r.service)));
  for (const service of services) {
    const svcRows = allRecords.filter((r) => r.service === service);
    const recentRows = svcRows.filter((r) => recentDates.has(r.date));
    const priorRows = svcRows.filter((r) => priorDates.has(r.date));

    const recentReq = recentRows.reduce((s, r) => s + r.requests, 0);
    const recentErr = recentRows.reduce((s, r) => s + r.errors, 0);
    const priorReq = priorRows.reduce((s, r) => s + r.requests, 0);
    const priorErr = priorRows.reduce((s, r) => s + r.errors, 0);

    const recent7dErrorRatePct = recentReq > 0 ? round((recentErr / recentReq) * 100, 2) : null;
    const prior7dErrorRatePct = priorReq > 0 ? round((priorErr / priorReq) * 100, 2) : null;
    const errorRateDeltaPct =
      recent7dErrorRatePct !== null && prior7dErrorRatePct !== null
        ? round(recent7dErrorRatePct - prior7dErrorRatePct, 2)
        : null;

    const recentP95Raw = mean(
      recentRows.map((r) => r.p95_ms).filter((v): v is number => v !== null)
    );
    const priorP95Raw = mean(
      priorRows.map((r) => r.p95_ms).filter((v): v is number => v !== null)
    );

    const recent7dAvgP95Ms = recentP95Raw !== null ? round(recentP95Raw, 0) : null;
    const prior7dAvgP95Ms = priorP95Raw !== null ? round(priorP95Raw, 0) : null;
    const p95DeltaMs =
      recent7dAvgP95Ms !== null && prior7dAvgP95Ms !== null
        ? round(recent7dAvgP95Ms - prior7dAvgP95Ms, 0)
        : null;

    trendByService.set(service, {
      recent7dErrorRatePct,
      prior7dErrorRatePct,
      errorRateDeltaPct,
      recent7dAvgP95Ms,
      prior7dAvgP95Ms,
      p95DeltaMs,
    });
  }

  return trendByService;
}

export function detectServiceAlerts(services: ServiceMetric[]): ServiceAlert[] {
  const alerts: ServiceAlert[] = [];

  for (const svc of services) {
    const errDelta = svc.errorRateDeltaPct ?? 0;
    const p95Delta = svc.p95DeltaMs ?? 0;

    if (errDelta >= 0.75 || p95Delta >= 200 || svc.errorRatePct >= 1.5) {
      const parts: string[] = [];
      if (svc.recent7dErrorRatePct !== null && svc.prior7dErrorRatePct !== null) {
        parts.push(
          `7d error rate rose from ${svc.prior7dErrorRatePct}% to ${svc.recent7dErrorRatePct}% (+${errDelta} pts)`
        );
      } else {
        parts.push(`Error rate is ${svc.errorRatePct}%`);
      }

      if (svc.recent7dAvgP95Ms !== null && svc.prior7dAvgP95Ms !== null && p95Delta >= 100) {
        parts.push(
          `P95 latency jumped from ${svc.prior7dAvgP95Ms} ms to ${svc.recent7dAvgP95Ms} ms (+${p95Delta} ms)`
        );
      }

      alerts.push({
        id: `alert-${svc.service}`,
        service: svc.service,
        severity: "critical",
        title: `${svc.service} is actively degrading`,
        detail: parts.join("; ") + ".",
        recommendation: `Inspect ${svc.service} (${svc.region}) deployments, error logs, and upstream dependencies immediately.`,
      });
    } else if ((svc.avgP95Ms ?? 0) >= 500 || errDelta >= 0.25) {
      alerts.push({
        id: `alert-${svc.service}`,
        service: svc.service,
        severity: "warning",
        title: `${svc.service} has elevated tail latency`,
        detail: `Avg P95 is ${svc.avgP95Ms ?? "—"} ms (max ${svc.maxP95Ms ?? "—"} ms) in ${svc.region} across ${svc.requests.toLocaleString()} requests.`,
        recommendation: `Check query/worker bottlenecks or async offload opportunities for ${svc.service}.`,
      });
    }
  }

  return alerts.sort((a, b) =>
    a.severity === b.severity ? 0 : a.severity === "critical" ? -1 : 1
  );
}

/**
 * Cleans raw telemetry, applies optional UI filters, and returns KPIs,
 * per-service health rollups, trend alerts, and a daily chart series.
 */
export function analyzeUsage(
  rawRecords: RawUsageRecord[],
  filters: UsageFilters = {}
): UsageAnalysis {
  const { records: allClean, quality } = cleanUsageRecords(rawRecords);

  const availableServices = Array.from(new Set(allClean.map((r) => r.service))).sort();
  const allDates = allClean.map((r) => r.date);
  const availableBounds = {
    minDate: allDates.length > 0 ? allDates[0] : null,
    maxDate: allDates.length > 0 ? allDates[allDates.length - 1] : null,
  };

  const trendByService = computeWindowTrends(allClean);

  const serviceFilter = filters.service?.trim().toLowerCase();
  const fromFilter = filters.from?.trim();
  const toFilter = filters.to?.trim();
  const queryFilter = filters.query?.trim().toLowerCase();

  const filtered = allClean.filter((row) => {
    if (serviceFilter && serviceFilter !== "all" && row.service !== serviceFilter) {
      return false;
    }
    if (fromFilter && row.date < fromFilter) {
      return false;
    }
    if (toFilter && row.date > toFilter) {
      return false;
    }
    if (queryFilter) {
      const haystack = `${row.service} ${row.region} ${row.date}`.toLowerCase();
      if (!haystack.includes(queryFilter)) {
        return false;
      }
    }
    return true;
  });

  const totalRequests = filtered.reduce((sum, r) => sum + r.requests, 0);
  const totalErrors = filtered.reduce((sum, r) => sum + r.errors, 0);
  const errorRatePct = totalRequests > 0 ? round((totalErrors / totalRequests) * 100, 2) : 0;

  const validLatencies = filtered.filter((r): r is CleanedUsageRecord & { p95_ms: number } => r.p95_ms !== null);
  const avgP95Raw = mean(validLatencies.map((r) => r.p95_ms));
  const avgP95Ms = avgP95Raw !== null ? round(avgP95Raw, 0) : null;

  let maxP95Ms: number | null = null;
  let maxP95Context: { service: string; date: string } | null = null;
  for (const row of validLatencies) {
    if (maxP95Ms === null || row.p95_ms > maxP95Ms) {
      maxP95Ms = row.p95_ms;
      maxP95Context = { service: row.service, date: row.date };
    }
  }

  const totalCostUsd = round(
    filtered.reduce((sum, r) => sum + (r.cost_usd ?? 0), 0),
    2
  );
  const costPerMillionRequests =
    totalRequests > 0 ? round((totalCostUsd / totalRequests) * 1_000_000, 2) : 0;

  const filteredDates = filtered.map((r) => r.date);
  const summary: UsageSummary = {
    totalRequests,
    totalErrors,
    errorRatePct,
    avgP95Ms,
    maxP95Ms,
    maxP95Context,
    totalCostUsd,
    costPerMillionRequests,
    recordCount: filtered.length,
    serviceCount: new Set(filtered.map((r) => r.service)).size,
    dateRange: {
      min: filteredDates.length > 0 ? filteredDates[0] : null,
      max: filteredDates.length > 0 ? filteredDates[filteredDates.length - 1] : null,
    },
  };

  // Per-service rollup
  const groupedByService = new Map<string, CleanedUsageRecord[]>();
  for (const row of filtered) {
    const list = groupedByService.get(row.service) ?? [];
    list.push(row);
    groupedByService.set(row.service, list);
  }

  const services: ServiceMetric[] = [];
  for (const [service, rows] of groupedByService.entries()) {
    const requests = rows.reduce((s, r) => s + r.requests, 0);
    const errors = rows.reduce((s, r) => s + r.errors, 0);
    const svcErrorRate = requests > 0 ? round((errors / requests) * 100, 2) : 0;
    const p95Values = rows.map((r) => r.p95_ms).filter((v): v is number => v !== null);
    const avgSvcP95Raw = mean(p95Values);
    const avgSvcP95 = avgSvcP95Raw !== null ? round(avgSvcP95Raw, 0) : null;
    const maxSvcP95 = p95Values.length > 0 ? Math.max(...p95Values) : null;
    const costUsd = round(
      rows.reduce((s, r) => s + (r.cost_usd ?? 0), 0),
      2
    );
    const costPer1kRequests = requests > 0 ? round((costUsd / requests) * 1000, 4) : 0;

    const trend = trendByService.get(service) ?? {
      recent7dErrorRatePct: null,
      prior7dErrorRatePct: null,
      errorRateDeltaPct: null,
      recent7dAvgP95Ms: null,
      prior7dAvgP95Ms: null,
      p95DeltaMs: null,
    };

    const errDelta = trend.errorRateDeltaPct ?? 0;
    const p95Delta = trend.p95DeltaMs ?? 0;

    let status: HealthStatus = "healthy";
    if (svcErrorRate >= 1.5 || errDelta >= 0.75 || p95Delta >= 200) {
      status = "critical";
    } else if (svcErrorRate >= 0.6 || (avgSvcP95 ?? 0) >= 500 || errDelta >= 0.25) {
      status = "warning";
    }

    services.push({
      service,
      region: rows[0]?.region ?? "unknown",
      days: new Set(rows.map((r) => r.date)).size,
      requests,
      errors,
      errorRatePct: svcErrorRate,
      avgP95Ms: avgSvcP95,
      maxP95Ms: maxSvcP95,
      costUsd,
      costPer1kRequests,
      ...trend,
      status,
    });
  }

  // Default order: critical -> warning -> healthy, then highest error rate
  const severityRank: Record<HealthStatus, number> = {
    critical: 0,
    warning: 1,
    healthy: 2,
  };
  services.sort(
    (a, b) =>
      severityRank[a.status] - severityRank[b.status] || b.errorRatePct - a.errorRatePct
  );

  // Daily time-series
  const groupedByDate = new Map<string, CleanedUsageRecord[]>();
  for (const row of filtered) {
    const list = groupedByDate.get(row.date) ?? [];
    list.push(row);
    groupedByDate.set(row.date, list);
  }

  const dailySeries: DailyPoint[] = Array.from(groupedByDate.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, rows]) => {
      const requests = rows.reduce((s, r) => s + r.requests, 0);
      const errors = rows.reduce((s, r) => s + r.errors, 0);
      const p95Values = rows.map((r) => r.p95_ms).filter((v): v is number => v !== null);
      const avgRaw = mean(p95Values);
      return {
        date,
        requests,
        errors,
        errorRatePct: requests > 0 ? round((errors / requests) * 100, 2) : 0,
        avgP95Ms: avgRaw !== null ? round(avgRaw, 0) : null,
        costUsd: round(
          rows.reduce((s, r) => s + (r.cost_usd ?? 0), 0),
          2
        ),
      };
    });

  const alerts = detectServiceAlerts(services);

  return {
    availableServices,
    availableBounds,
    quality,
    summary,
    services,
    alerts,
    dailySeries,
    rows: filtered,
  };
}
