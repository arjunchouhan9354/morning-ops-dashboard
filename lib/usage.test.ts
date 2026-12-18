import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeUsage, cleanUsageRecords, type RawUsageRecord } from "./usage.ts";

describe("cleanUsageRecords", () => {
  it("deduplicates exact rows, normalizes casing, handles null p95 and negative costs, and sorts by date", () => {
    const sample: RawUsageRecord[] = [
      {
        date: "2026-10-12",
        service: "payments-api",
        region: "ap-south-1",
        requests: 1000,
        errors: 10,
        p95_ms: 150,
        cost_usd: 50,
      },
      {
        date: "2026-10-12",
        service: "payments-api",
        region: "ap-south-1",
        requests: 1000,
        errors: 10,
        p95_ms: 150,
        cost_usd: 50,
      },
      {
        date: "2026-10-05",
        service: "Media-Resize",
        region: "us-east-1",
        requests: 500,
        errors: 5,
        p95_ms: null,
        cost_usd: -25.5,
      },
    ];

    const { records, quality } = cleanUsageRecords(sample);

    assert.equal(records.length, 2);
    assert.equal(quality.duplicatesRemoved.length, 1);
    assert.equal(quality.normalizedNames.length, 1);
    assert.equal(quality.nullLatencyRecords.length, 1);
    assert.equal(quality.negativeCostRecords.length, 1);
    assert.equal(quality.reorderedRows, true);

    assert.equal(records[0].date, "2026-10-05");
    assert.equal(records[0].service, "media-resize");
    assert.equal(records[0].p95_ms, null);
    assert.equal(records[0].cost_usd, null);
  });

  it("flags same-day non-identical service collisions after casing normalization", () => {
    const sample: RawUsageRecord[] = [
      {
        date: "2026-10-19",
        service: "payments-api",
        region: "ap-south-1",
        requests: 95000,
        errors: 400,
        p95_ms: 180,
        cost_usd: 95,
      },
      {
        date: "2026-10-19",
        service: "Payments-API",
        region: "ap-south-1",
        requests: 588000,
        errors: 700,
        p95_ms: 46,
        cost_usd: 147,
      },
      {
        date: "2026-10-19",
        service: "web-gateway",
        region: "ap-south-1",
        requests: 600000,
        errors: 500,
        p95_ms: 44,
        cost_usd: 150,
      },
    ];

    const { records, quality } = cleanUsageRecords(sample);
    assert.equal(records.length, 3);
    assert.equal(quality.collisionWarnings.length, 1);
    assert.equal(quality.collisionWarnings[0].service, "payments-api");
  });
});

describe("analyzeUsage on service-usage.json", () => {
  it("cleans known rough edges, filters by service, and flags search degradation", () => {
    const raw = JSON.parse(
      readFileSync(join(process.cwd(), "data", "service-usage.json"), "utf-8")
    ) as RawUsageRecord[];

    const full = analyzeUsage(raw);

    assert.equal(full.quality.rawCount, 241);
    assert.equal(full.quality.cleanCount, 240);
    assert.equal(full.quality.duplicatesRemoved.length, 1);
    assert.equal(full.quality.nullLatencyRecords.length, 2);
    assert.equal(full.quality.negativeCostRecords.length, 1);
    assert.equal(full.quality.normalizedNames.length, 1);
    assert.equal(full.quality.collisionWarnings.length, 1);
    assert.equal(full.quality.reorderedRows, true);

    assert.ok(
      full.alerts.some((a) => a.service === "search" && a.severity === "critical"),
      "Expected critical alert for degrading search service"
    );

    const searchOnly = analyzeUsage(raw, {
      service: "search",
      from: "2026-10-25",
      to: "2026-10-30",
    });

    assert.equal(searchOnly.summary.serviceCount, 1);
    assert.equal(searchOnly.summary.recordCount, 6);
    assert.equal(searchOnly.services[0].service, "search");
  });
});
