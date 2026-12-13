"use client";
/**
 * Page 4: Computer vision with GenAI evals.
 *
 * Everything shown is computed from the exported per-image results, so the
 * confidence-threshold panel can recompute "auto-accept vs human review"
 * live. If the server has an API key, any test image can also be sent to a
 * real Claude model through /api/vision-eval.
 */
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { C, axisProps, gridProps, legendText } from "@/lib/chartTheme";
import type { GateKey, ItemResult, LiveEvalResult, ModelResult, VisionEvalData } from "@/lib/types-vision";
import { ChartTooltip } from "../ChartTooltip";
import { Card, KpiRow, Note, PageHeader, TableWrap, WhyItMatters } from "../ui";

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const SERIES = [C.teal, C.slate]; // model A, model B (identity, not status)

function gateValue(m: ModelResult, k: GateKey): string {
  const v = m.metrics[k];
  return k === "dims_mae_cm" ? `${v.toFixed(1)} cm` : k === "judge_mean" ? v.toFixed(1) : pct(v);
}

function PassFail({ ok }: { ok: boolean }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ${ok ? "bg-teal-soft text-teal" : "bg-claret text-white"}`}>
      <span aria-hidden>{ok ? "✓" : "✕"}</span>
      {ok ? "Pass" : "Fail"}
    </span>
  );
}

/** Auto-accept an image only if BOTH the damage call and the label read are
 *  at least `t` confident; everything else goes to a human. */
function routing(items: ItemResult[], t: number) {
  const auto = items.filter((r) => r.damage_conf >= t && r.read_conf >= t);
  const autoErrors = auto.filter((r) => !r.damage_correct || !r.awb_correct).length;
  const allErrors = items.filter((r) => !r.damage_correct || !r.awb_correct).length;
  return {
    automation: auto.length / items.length,
    autoErrorRate: auto.length ? autoErrors / auto.length : 0,
    autoErrors,
    caughtByHumans: allErrors - autoErrors,
    allErrors,
    reviewed: items.length - auto.length,
  };
}

export default function VisionEval({ data }: { data: VisionEvalData }) {
  const [mi, setMi] = useState(0);
  const [thr, setThr] = useState(0.8);
  const [selected, setSelected] = useState(data.test_set.find((t) => t.damage !== "none")?.id ?? data.test_set[0].id);
  const [live, setLive] = useState<boolean | null>(null);
  const [liveResult, setLiveResult] = useState<Record<string, LiveEvalResult>>({});
  const [liveState, setLiveState] = useState<{ busy: boolean; error?: string }>({ busy: false });

  // Ask the server whether a model API key is configured (never exposes the key).
  useEffect(() => {
    fetch("/api/vision-eval")
      .then((r) => r.json())
      .then((j) => setLive(Boolean(j.live)))
      .catch(() => setLive(false));
  }, []);

  const m = data.models[mi];
  const gateKeys = Object.keys(data.gate) as GateKey[];
  const passed = gateKeys.filter((k) => m.gate[k]).length;
  const failed = gateKeys.filter((k) => !m.gate[k]);
  const r = useMemo(() => routing(m.items, thr), [m, thr]);
  const curve = useMemo(
    () =>
      Array.from({ length: 19 }, (_, i) => 0.5 + i * 0.025).map((t) => {
        const x = routing(m.items, t);
        return { t: Number(t.toFixed(3)), automation: x.automation * 100, error: x.autoErrorRate * 100 };
      }),
    [m],
  );

  // Most frequent off-diagonal confusion (the model's typical mistake).
  let worst = { truth: "", pred: "", n: 0 };
  m.confusion.forEach((row, i) =>
    row.forEach((n, j) => {
      if (i !== j && n > worst.n) worst = { truth: data.classes[i], pred: data.classes[j], n };
    }),
  );
  const cmMax = Math.max(...m.confusion.flat());

  const fieldData = [
    { field: "Damage type", key: "damage_type_accuracy" },
    { field: "AWB number", key: "awb_accuracy" },
    { field: "Pieces", key: "pieces_accuracy" },
    { field: "Destination", key: "dest_accuracy" },
  ].map((f) => Object.fromEntries([["field", f.field], ...data.models.map((mm, i) => [`m${i}`, mm.metrics[f.key as keyof typeof mm.metrics] as number * 100])]));
  const judgeData = (["accuracy", "completeness", "actionability"] as const).map((k) =>
    Object.fromEntries([["criterion", k[0].toUpperCase() + k.slice(1)], ...data.models.map((mm, i) => [`m${i}`, mm.metrics.judge_by_criterion[k]])]),
  );
  const weakestField = [...fieldData].sort((a, b) => (a[`m${mi}`] as number) - (b[`m${mi}`] as number))[0];

  const truth = data.test_set.find((t) => t.id === selected)!;
  const pred = m.items.find((x) => x.id === selected)!;
  const lr = liveResult[selected];

  async function runLive() {
    setLiveState({ busy: true });
    try {
      const res = await fetch("/api/vision-eval", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: selected }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? `HTTP ${res.status}`);
      setLiveResult((s) => ({ ...s, [selected]: j as LiveEvalResult }));
      setLiveState({ busy: false });
    } catch (e) {
      setLiveState({ busy: false, error: e instanceof Error ? e.message : "Request failed" });
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Vision AI evals: damage, labels, dimensions"
        subtitle="No model training. An evaluation harness scores vision-language models on a labelled test set and shows whether they are good enough to deploy, and where people still need to check."
      >
        <div role="group" aria-label="Model under test" className="flex flex-wrap gap-2">
          {data.models.map((mm, i) => (
            <button
              key={mm.name}
              type="button"
              aria-pressed={mi === i}
              onClick={() => setMi(i)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${mi === i ? "border-teal bg-teal-soft" : "border-line bg-surface hover:bg-canvas"}`}
            >
              {mm.name.replace(/:.*\(simulated\)/, " (simulated)")}
            </button>
          ))}
        </div>
      </PageHeader>
      <WhyItMatters section="where-generative-ai-fits" linkText="Why evaluation comes first">
        Computer vision can read labels, spot damage and estimate dimensions, but only a measured model should be trusted on the floor. This harness scores each candidate on a fixed, labelled test set against a clear deploy threshold before any rollout.
      </WhyItMatters>

      <KpiRow
        items={[
          { label: "Damage recall", value: pct(m.metrics.damage_recall), sub: `precision ${pct(m.metrics.damage_precision)} · F1 ${m.metrics.damage_f1.toFixed(2)}`, tone: m.gate.damage_recall ? "teal" : "claret" },
          { label: "AWB read accuracy", value: pct(m.metrics.awb_accuracy), sub: "exact match, all 11 digits", tone: m.gate.awb_accuracy ? "teal" : "claret" },
          { label: "Dimension MAE", value: `${m.metrics.dims_mae_cm.toFixed(1)} cm`, sub: `${pct(m.metrics.dims_within_3cm)} within 3 cm`, tone: m.gate.dims_mae_cm ? "teal" : "claret" },
          { label: "Judge score", value: `${m.metrics.judge_mean.toFixed(1)} / 5`, sub: "report quality rubric", tone: m.gate.judge_mean ? "teal" : "claret" },
          { label: "Deployment gate", value: `${passed} / ${gateKeys.length}`, sub: passed === gateKeys.length ? "ready to deploy" : "human review still needed", tone: passed === gateKeys.length ? "teal" : "claret" },
        ]}
      />

      <Card
        title={
          passed === gateKeys.length
            ? `${m.name.replace(/:.*\(simulated\)/, " (simulated)")} clears every deployment threshold`
            : `${m.name.replace(/:.*\(simulated\)/, " (simulated)")} is not ready for full automation: it fails ${failed.map((k) => data.gate[k].label.replace(/^(Damage|Dimension|Judge)/, (w) => w.toLowerCase())).join(" and ")}`
        }
        subtitle="Thresholds agreed with operations before looking at results. Each row says why that threshold matters."
      >
        <TableWrap>
          <table className="w-full min-w-[620px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="py-2 pr-3 font-medium">Criterion</th>
                <th className="py-2 pr-3 font-medium">Threshold</th>
                {data.models.map((mm) => (
                  <th key={mm.name} className="py-2 pr-3 font-medium">{mm.name.replace(/:.*\(simulated\)/, " (simulated)")}</th>
                ))}
                <th className="py-2 font-medium">Why it matters</th>
              </tr>
            </thead>
            <tbody>
              {gateKeys.map((k) => {
                const g = data.gate[k];
                return (
                  <tr key={k} className="border-b border-line last:border-0">
                    <td className="py-2 pr-3 font-medium">{g.label}</td>
                    <td className="py-2 pr-3 tabular-nums">{g.min !== undefined ? `≥ ${k === "judge_mean" ? g.min.toFixed(1) : pct(g.min)}` : `≤ ${g.max} cm`}</td>
                    {data.models.map((mm) => (
                      <td key={mm.name} className="py-2 pr-3 whitespace-nowrap tabular-nums">
                        <span className="mr-2">{gateValue(mm, k)}</span>
                        <PassFail ok={mm.gate[k]} />
                      </td>
                    ))}
                    <td className="py-2 text-xs text-muted">{g.why}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </TableWrap>
      </Card>

      <Card
        title={`At ${thr.toFixed(2)} confidence, ${pct(r.automation)} of photos clear automatically with ${pct(r.autoErrorRate)} errors; ${r.reviewed} go to a human`}
        subtitle="Routing rule: auto-accept only when both the damage call and the label read are at least this confident. Everything else is queued for human review."
      >
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
          <div className="min-w-0 lg:col-span-2">
            <label htmlFor="conf" className="flex items-center justify-between text-sm font-medium">
              Confidence threshold <span className="tabular-nums">{thr.toFixed(2)}</span>
            </label>
            <input id="conf" type="range" min={0.5} max={0.95} step={0.01} value={thr} onChange={(e) => setThr(Number(e.target.value))} className="mt-2 w-full accent-teal" />
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              {[
                ["Auto-cleared", pct(r.automation)],
                ["Errors slipping through", `${r.autoErrors}`],
                ["Errors caught by people", `${r.caughtByHumans} of ${r.allErrors}`],
              ].map(([k, v]) => (
                <div key={k} className="rounded-lg bg-canvas p-2">
                  <dt className="text-xs text-muted">{k}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
            <Note>
              Higher thresholds send more photos to people but let fewer mistakes through. The deployment decision is where the line sits on this trade-off, not a single accuracy number.
            </Note>
          </div>
          <div className="h-56 min-w-0 lg:col-span-3">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={curve} margin={{ top: 8, right: 8, bottom: 12, left: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="t" type="number" domain={[0.5, 0.95]} {...axisProps} label={{ value: "Confidence threshold", position: "insideBottom", offset: -6, fontSize: 11, fill: C.text }} />
                <YAxis {...axisProps} width={48} unit="%" domain={[0, 100]} />
                <Tooltip content={<ChartTooltip labelFormat={(l) => `Threshold ${Number(l).toFixed(2)}`} format={(v) => `${v.toFixed(0)}%`} />} />
                <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} iconType="plainline" />
                <ReferenceLine x={thr} stroke={C.slate} strokeDasharray="3 3" />
                <Line dataKey="automation" name="Share auto-cleared" stroke={C.teal} strokeWidth={2} dot={false} isAnimationActive={false} />
                <Line dataKey="error" name="Error rate in auto-cleared" stroke={C.claret} strokeWidth={2} dot={false} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card
          title={worst.n ? `Most common mistake: ${worst.truth} called "${worst.pred}" (${worst.n}×)` : "No damage-class confusions"}
          subtitle={`Damage confusion matrix for ${m.name.replace(/:.*\(simulated\)/, " (simulated)")}: rows are the truth, columns the model's call. Diagonal = correct.`}
        >
          <TableWrap>
            <table className="w-full min-w-[360px] border-separate border-spacing-0.5 text-center text-sm tabular-nums">
              <thead>
                <tr>
                  <th className="p-1 text-left text-xs font-medium text-muted">Truth ↓ / Model →</th>
                  {data.classes.map((c) => (
                    <th key={c} className="p-1 text-xs font-medium text-muted">{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {m.confusion.map((row, i) => (
                  <tr key={data.classes[i]}>
                    <th className="p-1 text-left text-xs font-medium text-muted">{data.classes[i]}</th>
                    {row.map((n, j) => {
                      const a = n / cmMax;
                      const diag = i === j;
                      return (
                        <td
                          key={j}
                          className={`rounded p-2 ${n && !diag ? "font-semibold" : ""}`}
                          style={{
                            background: n === 0 ? "#f8fafc" : diag ? `rgba(13,148,136,${0.15 + 0.6 * a})` : `rgba(163,18,58,${0.15 + 0.5 * a})`,
                            color: n && a > 0.6 ? "#fff" : undefined,
                          }}
                          title={`${data.classes[i]} → ${data.classes[j]}: ${n}`}
                        >
                          {n}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrap>
          <Note>
            Damage vs no-damage: precision {pct(m.metrics.damage_precision)}, recall {pct(m.metrics.damage_recall)}, F1 {m.metrics.damage_f1.toFixed(2)}. Claret cells are errors; a damaged box called &quot;none&quot; (left column) is the costly one.
          </Note>
        </Card>

        <Card
          title={`${weakestField.field} is the weakest field for ${m.name.replace(/:.*\(simulated\)/, " (simulated)")} at ${(weakestField[`m${mi}`] as number).toFixed(0)}% exact match`}
          subtitle="Field-level accuracy on the 40 test images, both models. Blurred photos and smudged labels drive most read errors."
        >
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={fieldData} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="field" {...axisProps} interval={0} />
                <YAxis {...axisProps} width={48} unit="%" domain={[0, 100]} />
                <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip format={(v) => `${v.toFixed(0)}%`} />} />
                <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
                {data.models.map((mm, i) => (
                  <Bar key={mm.name} dataKey={`m${i}`} name={mm.name.replace(/:.*\(simulated\)/, " (simulated)")} fill={SERIES[i]} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
          <Note>
            Dimensions: mean absolute error {data.models.map((mm) => `${mm.name.replace(/:.*\(simulated\)/, " (simulated)")} ${mm.metrics.dims_mae_cm.toFixed(1)} cm`).join(", ")}, estimated from the 10 cm reference grid.
          </Note>
        </Card>
      </div>

      <Card
        title={`Judge rubric (rule-based stand-in for an LLM judge): reports score ${m.metrics.judge_mean.toFixed(1)}/5 on average; ${
          Object.entries(m.metrics.judge_by_criterion).sort((a, b) => a[1] - b[1])[0][0]
        } is the weakest criterion`}
        subtitle="Each free-text damage report is graded 1-5 for accuracy (right damage?), completeness (says where?) and actionability (says what to do?)."
      >
        <div className="h-52">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={judgeData} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 8 }} barGap={2}>
              <CartesianGrid {...gridProps} horizontal={false} vertical />
              <XAxis type="number" domain={[0, 5]} {...axisProps} ticks={[0, 1, 2, 3, 4, 5]} />
              <YAxis type="category" dataKey="criterion" {...axisProps} width={100} />
              <Tooltip cursor={{ fill: "#f1f5f9" }} content={<ChartTooltip format={(v) => `${v.toFixed(2)} / 5`} />} />
              <Legend verticalAlign="top" wrapperStyle={{ fontSize: 12 }} formatter={legendText} />
              <ReferenceLine x={data.gate.judge_mean.min} stroke={C.slate} strokeDasharray="3 3" />
              {data.models.map((mm, i) => (
                <Bar key={mm.name} dataKey={`m${i}`} name={mm.name.replace(/:.*\(simulated\)/, " (simulated)")} fill={SERIES[i]} radius={[0, 3, 3, 0]} isAnimationActive={false} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
        <Note>{data.notes.simulated}</Note>
      </Card>

      <Card
        title="Inspect any test image: ground truth vs the model's answer"
        subtitle={
          live === null
            ? "Checking whether a live model is configured…"
            : live
              ? "A model API key is configured on the server: you can run a live evaluation of the selected image with Claude."
              : "No API key configured, so the page shows precomputed results. Add ANTHROPIC_API_KEY in Vercel to enable live evaluation."
        }
      >
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
          <div className="min-w-0 lg:col-span-2">
            <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-8 lg:grid-cols-5">
              {data.test_set.map((t) => {
                const it = m.items.find((x) => x.id === t.id)!;
                const ok = it.damage_correct && it.awb_correct;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelected(t.id)}
                    aria-pressed={selected === t.id}
                    aria-label={`${t.id}: truth ${t.damage}, ${ok ? "model correct" : "model error"}`}
                    className={`relative overflow-hidden rounded border-2 ${selected === t.id ? "border-ink" : "border-transparent"}`}
                  >
                    <Image src={`/vision/${t.id}.png`} alt="" width={64} height={48} className="h-auto w-full" />
                    <span className={`absolute right-0.5 top-0.5 rounded px-1 text-[10px] font-bold leading-4 ${ok ? "bg-teal text-white" : "bg-claret text-white"}`} aria-hidden>
                      {ok ? "✓" : "✕"}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-muted">✓ / ✕ = damage class and AWB both correct for {m.name.replace(/:.*\(simulated\)/, " (simulated)")}.</p>
          </div>
          <div className="min-w-0 lg:col-span-3">
            <Image src={`/vision/${truth.id}.png`} alt={`Test image ${truth.id}: ${truth.damage} damage`} width={640} height={480} className="h-auto w-full rounded-lg border border-line" />
            <TableWrap>
              <table className="mt-3 w-full min-w-[440px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="py-1.5 pr-3 font-medium">Field</th>
                    <th className="py-1.5 pr-3 font-medium">Truth</th>
                    <th className="py-1.5 pr-3 font-medium">{m.name.replace(/:.*\(simulated\)/, " (simulated)")}</th>
                    {lr && <th className="py-1.5 font-medium">Live: {lr.model}</th>}
                  </tr>
                </thead>
                <tbody>
                  {[
                    ["Damage", `${truth.damage}${truth.severity !== "n/a" ? ` (${truth.severity})` : ""}`, pred.pred_damage, pred.damage_correct, lr?.prediction.damage, lr?.scores.damage_correct],
                    ["AWB", truth.awb, pred.awb_pred, pred.awb_correct, lr?.prediction.awb, lr?.scores.awb_correct],
                    ["Length × height", `${truth.length_cm} × ${truth.height_cm} cm`, `${pred.length_pred.toFixed(0)} × ${pred.height_pred.toFixed(0)} cm`, pred.dim_abs_err <= 3, lr ? `${lr.prediction.length_cm.toFixed(0)} × ${lr.prediction.height_cm.toFixed(0)} cm` : undefined, lr ? lr.scores.dim_abs_err <= 3 : undefined],
                    ["Report", "", pred.description, pred.judge.accuracy >= 4, lr?.prediction.description, lr ? lr.judge.accuracy >= 4 : undefined],
                  ].map(([field, t, p, ok, lp, lok]) => (
                    <tr key={String(field)} className="border-b border-line align-top last:border-0">
                      <td className="py-1.5 pr-3 font-medium">{field}</td>
                      <td className="py-1.5 pr-3 font-mono text-xs">{t as string}</td>
                      <td className="py-1.5 pr-3 text-xs">
                        <span aria-hidden className={ok ? "text-teal" : "text-claret"}>{ok ? "✓ " : "✕ "}</span>
                        <span className="sr-only">{ok ? "correct: " : "wrong: "}</span>
                        {p as string}
                      </td>
                      {lr && (
                        <td className="py-1.5 text-xs">
                          <span aria-hidden className={lok ? "text-teal" : "text-claret"}>{lok ? "✓ " : "✕ "}</span>
                          {lp as string}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableWrap>
            <p className="mt-2 text-xs text-muted">
              Photo conditions: {truth.blurred ? "blurred" : "sharp"}, label {truth.smudged_label ? "partly smudged (should go to a human)" : "clean"}. Judge: accuracy {pred.judge.accuracy}, completeness {pred.judge.completeness}, actionability {pred.judge.actionability}.
              {lr && ` Live judge: ${lr.judge.accuracy}/${lr.judge.completeness}/${lr.judge.actionability}. ${lr.judge.rationale}`}
            </p>
            {live && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button type="button" onClick={runLive} disabled={liveState.busy} className="rounded-lg bg-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                  {liveState.busy ? "Evaluating…" : "Run live evaluation with Claude"}
                </button>
                {liveState.error && <span className="text-sm text-claret" role="alert">{liveState.error}</span>}
              </div>
            )}
          </div>
        </div>
      </Card>

      <p className="text-xs text-muted">Synthetic sample data · 40 generated test images · seed {data.meta.seed}.</p>
    </div>
  );
}
