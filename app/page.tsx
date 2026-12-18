import rawUsageData from "@/data/service-usage.json";
import { analyzeUsage, type RawUsageRecord } from "@/lib/usage";
import { OpsDashboard } from "@/components/OpsDashboard";

export default function HomePage() {
  const initialData = analyzeUsage(rawUsageData as RawUsageRecord[]);
  return <OpsDashboard initialData={initialData} />;
}
