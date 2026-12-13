/**
 * Use case 2: forecasting and manpower planning.
 * Server component: imports the precomputed JSON and passes it to the
 * interactive client component.
 */
import data from "@/public/data/manpower.json";
import Manpower from "@/components/manpower/Manpower";
import type { ManpowerData } from "@/lib/types-manpower";

export const metadata = { title: "Manpower planning · Cargo Control Tower" };

export default function Page() {
  return <Manpower data={data as unknown as ManpowerData} />;
}
