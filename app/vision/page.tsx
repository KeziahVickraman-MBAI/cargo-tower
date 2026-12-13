/**
 * Use case 4: vision model evaluation harness.
 * Server component: imports precomputed eval results; the client component
 * optionally calls /api/vision-eval for live runs when an API key is set.
 */
import type { Metadata } from "next";
import data from "@/public/data/vision_eval.json";
import VisionEval from "@/components/vision/VisionEval";
import type { VisionEvalData } from "@/lib/types-vision";

export const metadata: Metadata = { title: "Vision AI evals · Cargo Control Tower" };

export default function Page() {
  return <VisionEval data={data as unknown as VisionEvalData} />;
}
