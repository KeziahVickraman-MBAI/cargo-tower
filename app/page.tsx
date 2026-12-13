/**
 * Home page = use case 1 (early warning).
 * Server component: imports the precomputed JSON at build time and hands it
 * to the interactive client component. No Python, no database at runtime.
 */
import data from "@/public/data/early_warning.json";
import EarlyWarning from "@/components/early-warning/EarlyWarning";
import type { EarlyWarningData } from "@/lib/types";

export default function Page() {
  return <EarlyWarning data={data as unknown as EarlyWarningData} />;
}
