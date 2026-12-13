/**
 * Optional live vision evaluation.
 *
 * GET  -> { live: boolean } : is ANTHROPIC_API_KEY set on the server?
 * POST -> { id } : evaluate ONE image from the fixed test set with a real
 *         Claude vision model, score it against ground truth with the same
 *         rules as analytics/vision_eval.py, then ask Claude to act as the
 *         LLM judge on the free-text damage report.
 *
 * Safety / cost controls:
 * - The API key is read on the server only and never sent to the browser.
 * - Only the 40 committed test images can be evaluated (no uploads), so a
 *   public URL cannot be used to spend the key on arbitrary images.
 * - Without a key the route returns 503 and the page shows precomputed results.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { connection } from "next/server";
import data from "@/public/data/vision_eval.json";
import type { LiveEvalResult, VisionEvalData } from "@/lib/types-vision";

const MODEL = "claude-opus-5-5";
// Two sequential model calls (vision + judge): allow up to 60 s on Vercel.
export const maxDuration = 60;
const evalData = data as unknown as VisionEvalData;

// JSON schema the vision model must answer in (structured outputs).
const PREDICTION_SCHEMA = {
  type: "object",
  properties: {
    damage: { type: "string", enum: ["none", "dent", "tear", "crush", "water"] },
    damage_confidence: { type: "number" },
    description: { type: "string" },
    awb: { type: "string" },
    pieces: { type: "string" },
    destination: { type: "string" },
    length_cm: { type: "number" },
    height_cm: { type: "number" },
    read_confidence: { type: "number" },
  },
  required: ["damage", "damage_confidence", "description", "awb", "pieces", "destination", "length_cm", "height_cm", "read_confidence"],
  additionalProperties: false,
};

const JUDGE_SCHEMA = {
  type: "object",
  properties: {
    accuracy: { type: "integer" },
    completeness: { type: "integer" },
    actionability: { type: "integer" },
    rationale: { type: "string" },
  },
  required: ["accuracy", "completeness", "actionability", "rationale"],
  additionalProperties: false,
};

export async function GET() {
  await connection(); // read the env at request time, not at build time
  return Response.json({ live: Boolean(process.env.ANTHROPIC_API_KEY), model: MODEL });
}

/** Send one request with structured output and return the parsed JSON. */
async function askJson(client: Anthropic, content: Anthropic.Beta.BetaContentBlockParam[], schema: object, maxTokens: number) {
  const response = await client.beta.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    // Server-side fallback: if the request is declined by a safety
    // classifier, the API retries it on a suitable fallback model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    // Extraction and grading are simple tasks: low effort keeps them fast and cheap.
    output_config: { effort: "low", format: { type: "json_schema", schema: schema as Record<string, unknown> } },
    messages: [{ role: "user", content }],
  });
  if (response.stop_reason === "refusal") throw new Error("The model declined this request.");
  if (response.stop_reason === "max_tokens") throw new Error("Response was cut off (max_tokens).");
  const text = response.content.find((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text");
  if (!text) throw new Error("No text in model response.");
  return JSON.parse(text.text);
}

export async function POST(request: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return Response.json({ mode: "precomputed", error: "ANTHROPIC_API_KEY is not set" }, { status: 503 });
  }

  // 1. Only images from the fixed test set are allowed.
  const body = (await request.json().catch(() => ({}))) as { id?: unknown };
  const truth = evalData.test_set.find((t) => t.id === body.id);
  if (!truth) return Response.json({ error: "Unknown test image id" }, { status: 400 });

  const client = new Anthropic(); // reads ANTHROPIC_API_KEY from the environment
  try {
    // 2. Vision model: image + task prompt -> structured prediction.
    const png = await readFile(path.join(process.cwd(), "public", "vision", `${truth.id}.png`));
    const pred = await askJson(
      client,
      [
        { type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } },
        { type: "text", text: evalData.prompt },
      ],
      PREDICTION_SCHEMA,
      4000,
    );

    // 3. Deterministic scoring, identical to analytics/vision_eval.py.
    const norm = (s: string) => s.replace(/\s+/g, "").toUpperCase();
    const scores = {
      damage_correct: pred.damage === truth.damage,
      detect_correct: (pred.damage !== "none") === (truth.damage !== "none"),
      awb_correct: norm(pred.awb).replace(/^AWB/, "") === norm(truth.awb),
      pieces_correct: norm(pred.pieces) === norm(truth.pieces),
      dest_correct: norm(pred.destination) === norm(truth.dest),
      dim_abs_err: (Math.abs(pred.length_cm - truth.length_cm) + Math.abs(pred.height_cm - truth.height_cm)) / 2,
    };

    // 4. LLM-as-judge: grade the free-text report against ground truth with
    //    an explicit rubric (the judge sees the truth; the vision model did not).
    const judge = await askJson(
      client,
      [
        {
          type: "text",
          text:
            `You are grading a cargo damage report written by an inspection model.\n` +
            `Ground truth: damage class = ${truth.damage}` +
            (truth.damage !== "none" ? ` (${truth.severity}), located on the right half of the box's front face.` : ".") +
            `\nReport to grade: "${pred.description}"\n\n` +
            `Score each criterion from 1 (poor) to 5 (excellent):\n` +
            `- accuracy: does the report identify the correct damage, or correctly say there is none?\n` +
            `- completeness: does it say where the damage is (or confirm the box is intact)?\n` +
            `- actionability: does it tell the handler what to do next?\n` +
            `Give a one-sentence rationale.`,
        },
      ],
      JUDGE_SCHEMA,
      2000,
    );

    const result: LiveEvalResult = { id: truth.id, model: MODEL, prediction: pred, scores, judge };
    return Response.json(result);
  } catch (err) {
    // Typed SDK errors first, then anything else.
    if (err instanceof Anthropic.RateLimitError) return Response.json({ error: "Rate limited, try again shortly." }, { status: 429 });
    if (err instanceof Anthropic.AuthenticationError) return Response.json({ error: "API key rejected." }, { status: 401 });
    if (err instanceof Anthropic.APIError) return Response.json({ error: `Model API error ${err.status}: ${err.message}` }, { status: 502 });
    return Response.json({ error: err instanceof Error ? err.message : "Unknown error" }, { status: 500 });
  }
}
