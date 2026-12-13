/**
 * Use case 3: flow optimisation. Server component that loads the precomputed
 * JSON (analytics/flow.py) and renders the interactive client page.
 */
import data from "@/public/data/flow.json";
import Flow from "@/components/flow/Flow";
import type { FlowData } from "@/lib/types-flow";

export const metadata = { title: "Flow optimisation · Cargo Control Tower" };

export default function Page() {
  return <Flow data={data as unknown as FlowData} />;
}
