"use client";
/**
 * "Draft response" panel: a simulated agent workflow for Act alerts.
 *
 * Steps follow the Approach note (roster -> documents -> airlines -> duty
 * manager). Every draft is computed deterministically in lib/agent.ts from the
 * synthetic data; there are no AI calls and nothing is sent. The final step
 * makes the human decision explicit: drafts stay drafts until approved.
 */
import Link from "next/link";
import { useMemo, useState } from "react";
import { draftResponse, LEAD_HOURS } from "@/lib/agent";
import { fmtDayHour } from "@/lib/format";
import type { Alert } from "@/lib/scenarios";
import type { AgentContext, Meta, UpcomingShipment } from "@/lib/types";
import { Card } from "../ui";

type Decision = "pending" | "approved" | "rejected";

function Step({ n, title, status, children }: { n: number; title: string; status: string; children: React.ReactNode }) {
  return (
    <li className="relative pl-10">
      <span aria-hidden className="absolute top-0 left-0 flex h-7 w-7 items-center justify-center rounded-full bg-teal-soft text-sm font-semibold text-teal-ink">
        {n}
      </span>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <h3 className="text-sm font-semibold">{title}</h3>
        <span className="text-xs text-muted">· {status}</span>
      </div>
      <div className="mt-1.5 space-y-2 text-sm">{children}</div>
    </li>
  );
}

function Draft({ children }: { children: React.ReactNode }) {
  return (
    <blockquote className="rounded-lg border border-dashed border-line bg-canvas px-3 py-2 text-xs leading-relaxed text-ink/80">
      <span className="mb-0.5 block font-semibold tracking-wide text-muted uppercase">Draft · not sent</span>
      {children}
    </blockquote>
  );
}

/** One recipient's draft; only the first is expanded so the panel stays short on a phone. */
function Recipient({ label, open, children }: { label: string; open: boolean; children: React.ReactNode }) {
  return (
    <details open={open} className="group">
      <summary className="cursor-pointer list-none text-xs font-medium marker:hidden">
        <span aria-hidden className="mr-1 inline-block text-muted transition-transform group-open:rotate-90">▸</span>
        {label}
      </summary>
      <div className="mt-1">{children}</div>
    </details>
  );
}

export default function AgentWorkflow({
  actAlerts,
  upcoming,
  agent,
  meta,
  threshold,
}: {
  actAlerts: Alert[];
  upcoming: UpcomingShipment[];
  agent: AgentContext;
  meta: Meta;
  threshold: number;
}) {
  const [pick, setPick] = useState(0);
  const [decision, setDecision] = useState<{ key: string; value: Decision }>({ key: "", value: "pending" });
  const alert = actAlerts[Math.min(pick, actAlerts.length - 1)];
  const draft = useMemo(
    () => (alert ? draftResponse(alert, upcoming, agent.standby, agent.min_rest_h, meta, threshold) : null),
    [alert, upcoming, agent, meta, threshold],
  );

  const badge = (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber/50 bg-amber-soft px-2 py-0.5 text-xs font-semibold text-ink">
      <span aria-hidden>⚙</span> Simulated agent workflow, human approval required
    </span>
  );

  if (!alert || !draft) {
    return (
      <Card title="No Act window, so no draft response is needed" subtitle="The simulated agent workflow runs only when an alert reaches Act (≥105% utilisation)." action={badge}>
        <p className="text-sm text-muted">Turn on a what-if scenario above to see how the agents would respond.</p>
      </Card>
    );
  }

  // Approval resets whenever the window or its drafts change (scenario toggles, threshold).
  const key = `${alert.start}|${alert.staffGap}|${draft.affected.length}|${threshold}`;
  const state: Decision = decision.key === key ? decision.value : "pending";
  const r = draft.roster;
  const nDocs = draft.docRequests.reduce((s, d) => s + d.items.length, 0);

  return (
    <Card
      title={`Draft response for the Act window ${draft.window}: ${r.selected.length} standby call-ins, ${draft.docRequests.length} forwarder request${draft.docRequests.length === 1 ? "" : "s"}, ${draft.preAlerts.length} airline pre-alert${draft.preAlerts.length === 1 ? "" : "s"} ${state === "pending" ? "awaiting approval" : state === "approved" ? "approved (simulated)" : "rejected"}`}
      subtitle={`Deterministic simulation from the synthetic data: no AI calls, nothing is sent. Steps follow the agentic workflow in the Approach note. Affected cargo = shipments landing from ${LEAD_HOURS}h before the window to its end (${draft.affected.length} shipments).`}
      action={badge}
    >
      {actAlerts.length > 1 && (
        <div role="group" aria-label="Act window" className="mb-4 flex flex-wrap gap-2">
          {actAlerts.map((a, i) => (
            <button
              key={a.start}
              type="button"
              aria-pressed={a === alert}
              onClick={() => setPick(i)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${a === alert ? "border-claret bg-claret-soft" : "border-line hover:bg-canvas"}`}
            >
              {a.window} · {(a.peakUtil * 100).toFixed(0)}%
            </button>
          ))}
        </div>
      )}

      <ol className="space-y-6">
        <Step n={1} title="Roster agent: standby call-in list" status={r.shortfall ? `drafted, ${r.shortfall} short` : "drafted"}>
          <p>
            Gap at the worst hour ({fmtDayHour(alert.worstTs)}, {r.shift} shift): <strong>{r.gap} staff</strong>.{" "}
            {r.neededSkills.length ? <>Cargo in this window needs: {r.neededSkills.join(", ")}. </> : null}
            {r.eligibleCount} of {r.poolSize} {r.shift}-shift standby staff are callable
            {r.excluded.length ? ` (${r.excluded.length} excluded by the rest rule)` : ""}; the draft calls in {r.selected.length}.
          </p>
          <ul className="flex flex-wrap gap-1.5">
            {r.selected.map((p) => (
              <li key={p.id} className="rounded-md border border-line bg-surface px-2 py-1 text-xs">
                <span className="font-mono font-semibold">{p.id}</span>
                <span className="text-muted"> · {p.why} · {p.rest_h}h rest</span>
              </li>
            ))}
            {r.excluded.map((p) => (
              <li key={p.id} className="rounded-md border border-dashed border-line px-2 py-1 text-xs text-muted line-through decoration-muted/60" title={p.reason}>
                <span className="font-mono">{p.id}</span> · {p.reason}
              </li>
            ))}
          </ul>
          {r.shortfall > 0 && (
            <p className="rounded-md bg-claret-soft px-2 py-1.5 text-xs text-ink">
              <strong>Standby covers {r.selected.length} of {r.gap}.</strong> The remaining {r.shortfall} need overtime or redeployment from export
              build-up: a decision for the duty manager.
            </p>
          )}
          <Draft>{r.message}</Draft>
        </Step>

        <Step
          n={2}
          title="Documents agent: missing paperwork"
          status={nDocs ? `${nDocs} shipment${nDocs === 1 ? "" : "s"}, ${draft.docRequests.length} request${draft.docRequests.length === 1 ? "" : "s"} drafted` : "nothing missing"}
        >
          {draft.docRequests.length ? (
            draft.docRequests.map((d, i) => (
              <Recipient key={d.forwarder} open={i === 0} label={`To ${d.forwarder} · ${d.items.length} AWB${d.items.length === 1 ? "" : "s"}`}>
                <Draft>{d.message}</Draft>
              </Recipient>
            ))
          ) : (
            <p className="text-muted">All {draft.affected.length} affected shipments have complete documents.</p>
          )}
        </Step>

        <Step
          n={3}
          title="Airline agent: pre-alerts"
          status={draft.preAlerts.length ? `${draft.preAlerts.length} drafted` : "none needed"}
        >
          <p className="text-xs text-muted">
            Shipments in the window with delay risk ≥ {threshold.toFixed(2)} (the threshold set in the delay-risk panel below), grouped by airline.
          </p>
          {draft.preAlerts.length ? (
            draft.preAlerts.map((a, i) => (
              <Recipient key={a.airline} open={i === 0} label={`To ${a.airline} · ${a.items.length} shipment${a.items.length === 1 ? "" : "s"}`}>
                <Draft>{a.message}</Draft>
              </Recipient>
            ))
          ) : (
            <p className="text-muted">No shipment in this window is above the risk threshold.</p>
          )}
        </Step>

        <Step n={4} title="Duty manager approval" status={state === "pending" ? "waiting for a human decision" : state}>
          <p>
            One summary for review: call in {r.selected.length} standby staff
            {r.shortfall ? ` and decide on ${r.shortfall} more` : ""}, send {draft.docRequests.length} document request
            {draft.docRequests.length === 1 ? "" : "s"} and {draft.preAlerts.length} airline pre-alert{draft.preAlerts.length === 1 ? "" : "s"}.
            Safety- and compliance-related items always stay with a person.
          </p>
          {state === "pending" ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setDecision({ key, value: "approved" })}
                className="rounded-lg bg-teal-ink px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal"
              >
                Approve drafts (simulated)
              </button>
              <button
                type="button"
                onClick={() => setDecision({ key, value: "rejected" })}
                className="rounded-lg border border-line px-3 py-1.5 text-sm font-medium hover:bg-canvas"
              >
                Reject and handle manually
              </button>
            </div>
          ) : (
            <div role="status" className={`rounded-md px-3 py-2 text-xs ${state === "approved" ? "bg-teal-soft" : "bg-canvas"}`}>
              <strong>{state === "approved" ? "Approved by the duty manager (simulated)." : "Rejected: drafts discarded (simulated)."}</strong>{" "}
              Logged to the audit trail with the drafts as shown. Nothing was sent: this is a demo.{" "}
              <button type="button" className="font-medium text-teal-ink underline" onClick={() => setDecision({ key, value: "pending" })}>
                Undo
              </button>
            </div>
          )}
        </Step>
      </ol>
      <p className="mt-4 text-xs text-muted">
        Standby staff, forwarders and airlines are fictional.{" "}
        <Link href="/approach#agentic-workflows-from-alert-to-action" className="font-medium text-teal-ink underline">
          How the agentic workflow and its guardrails are designed →
        </Link>
      </p>
    </Card>
  );
}
