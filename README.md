# Morning Ops Brief — Service Usage Dashboard

A Next.js (App Router + TypeScript) operations dashboard built to turn 30 days of imperfect service telemetry (`data/service-usage.json`) into an actionable morning health check.

**Live demo:** https://service-usage-dashboard-z3oj.vercel.app/

## Run in One Command

```bash
npm install && npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

Run the unit tests:

```bash
npm test
```

Production build & start:

```bash
npm run build && npm start
```

## What Was Built

- **Data Sanitization & Analytics (`lib/usage.ts`, `GET /api/usage`)**:
  - Cleans raw telemetry before computing KPIs, service rollups, daily trend series, and automated 7-day degradation alerts.
  - Supports query filtering by `service`, `from`, `to`, and `q` (service/region/date search).
- **Morning Ops UI (`components/OpsDashboard.tsx`, `components/TrendChart.tsx`)**:
  - **Needs Attention First** alerts highlighting services actively getting worse (`search`) or carrying sustained high tail latency (`reports`).
  - **4 Decision KPIs**: Overall Error Rate %, Avg P95 Latency (plus peak context), Total Spend (`$` + cost per 1M requests), and Traffic Volume.
  - **Interactive 30-Day Trend Chart**: Switch between Error Rate %, Avg P95 Latency, Daily Spend, and Requests.
  - **Sortable, Responsive Service Health Table** + **Cleaned Daily Telemetry Log** with inline anomaly badges and an expandable **Data Quality Audit** panel.

## Rough Edges Handled in `service-usage.json`

1. **Exact duplicate row removed**: `payments-api` on `2026-10-12` appeared twice identically (`241` raw rows → `240` clean rows).
2. **`null` P95 latencies excluded from averages**: `media-resize` (`2026-10-05`) and `auth-api` (`2026-10-15`) are kept for request/cost totals but excluded from P95 means instead of treating `null` as `0`.
3. **Negative cost excluded**: `search` on `2026-10-09` had `cost_usd: -130.28`, which is excluded from spend totals and flagged rather than subtracting from spend.
4. **Inconsistent service casing & same-day collision flagged**: `Payments-API` on `2026-10-19` is normalized to `payments-api`. Because `payments-api` already has a row on `2026-10-19` and `web-gateway` is missing on that day (while the `Payments-API` row matches `web-gateway` traffic volume), it is preserved and surfaced as a same-day collision warning rather than silently dropped.
5. **Out-of-order dates fixed**: `2026-10-26` rows appeared before `2026-10-25` (`ledger`); all records are sorted chronologically before charting or window comparisons.

## What I Would Change With More Time

- **Ingest into a database with schema validation**: Validate and quarantine malformed/duplicate events (like negative costs or the `2026-10-19` mislabeled `Payments-API` row) at ingestion time instead of cleaning on read.
- **Configurable SLO thresholds**: Let each service define its own error-rate and P95 budget (e.g., `reports` batch latency vs `web-gateway` edge latency) rather than using global thresholds.
- **Per-service overlay on the chart**: Allow comparing two services side-by-side when investigating correlated incidents.
