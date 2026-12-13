/**
 * Use case 6: network intelligence. Server component that loads the
 * precomputed benchmark JSON and renders the interactive client view.
 */
import data from "@/public/data/network.json";
import NetworkBenchmark from "@/components/network/NetworkBenchmark";
import type { NetworkData } from "@/lib/types-network";

export const metadata = { title: "Network intelligence · Cargo Control Tower" };

export default function Page() {
  return <NetworkBenchmark data={data as unknown as NetworkData} />;
}
