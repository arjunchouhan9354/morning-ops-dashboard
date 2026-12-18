import { NextRequest, NextResponse } from "next/server";
import rawUsageData from "@/data/service-usage.json";
import { analyzeUsage, type RawUsageRecord } from "@/lib/usage";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const service = searchParams.get("service") ?? undefined;
  const from = searchParams.get("from") ?? undefined;
  const to = searchParams.get("to") ?? undefined;
  const query = searchParams.get("q") ?? undefined;

  if (from && to && from > to) {
    return NextResponse.json(
      { error: "Invalid date range: 'from' must be on or before 'to'." },
      { status: 400 }
    );
  }

  const analysis = analyzeUsage(rawUsageData as RawUsageRecord[], {
    service,
    from,
    to,
    query,
  });

  return NextResponse.json(analysis);
}
