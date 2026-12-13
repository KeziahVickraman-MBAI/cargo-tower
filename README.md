# Cargo Control Tower

Prototypes of six AI use cases for an air cargo terminal, built as one web app.
**All data is synthetic** (generated with a fixed seed). Every page carries a "Synthetic sample data" label.

| # | Page | What it shows | Method |
|---|------|---------------|--------|
| 1 | Early warning (`/`) | 48h volume forecast, utilisation tiers (Watch 85% / Warning 95% / Act 105%), backlog, alert table with playbook actions, shipment delay risk | Gradient boosting with lag/rolling/calendar/schedule features, recursive 48h forecast, rolling-origin backtest vs seasonal naive, 80% band from backtest residuals; delay-risk classifier with time-based split |
| 2 | Manpower planning (`/manpower`) | Workload by shift, staff needed at 90% utilisation, roster gap, warehouse days-to-congestion | Holt-Winters (statsmodels) on shift-level workload, backtest vs naive |
| 3 | Flow optimisation (`/flow`) | Slotting by time-to-next-flight, ULD bin-packing load factor, truck dock queues before/after | Greedy heuristics, discrete-event simulation, Erlang C what-if |
| 4 | Vision AI evals (`/vision`) | Damage detection, AWB reading, dimension estimation on a labelled test set; deploy gate and human-review routing | Evaluation harness (no training), pluggable model interface, LLM-as-judge rubric, optional live Claude evaluation |
| 5 | Document AI (`/documents`) | AWB field extraction accuracy, pre-customs validation flags | Pluggable extractor (regex baseline), rule engine, recall/precision vs customs holds |
| 6 | Network intelligence (`/network`) | 8-station benchmark: throughput per staff-hour, dwell, SLA, gap to best | Mix-adjusted benchmarking with OLS (statsmodels) |

## Architecture

```
analytics/           Python: synthetic data -> models -> evals -> JSON
  run_all.py         one command regenerates everything
  config.py          SEED, AS_OF (fixed "now"), roster, tiers
  data_gen.py        hourly volumes driven by a published flight schedule
  forecast.py        page 1 forecast + backtest + band
  delay_risk.py      page 1 shipment risk model
  manpower.py, flow.py, vision_eval.py, documents.py, network.py
public/data/*.json   exported results (committed, read by the app)
public/vision/*.png  generated test images for page 4 (committed)
app/                 Next.js App Router pages + /api/vision-eval
components/          page components (Recharts charts are client components)
lib/                 JSON types, browser what-if engines (scenarios.ts, manpower.ts, flow.ts, ...)
```

Python never runs on Vercel. It runs once on your machine and writes JSON; the
pages import that JSON at build time. Interactive what-ifs (scenarios,
staffing levers, thresholds, dock count) are recalculated in the browser in
TypeScript from the exported forecasts.

## Run locally

Tested with Node 24 and Python 3.12 (Node 20+ and Python 3.11+ should work).

```bash
npm install
npm run dev            # http://localhost:3000
```

The committed JSON means the app works immediately; you only need Python to regenerate data.

## Regenerate the data

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r analytics/requirements.txt
python analytics/run_all.py      # ~15 s; writes public/data/*.json and public/vision/*.png
```

Output is deterministic: run it twice and `git diff public/` shows no changes. To change the
scenario world, edit `analytics/config.py` (seed, as-of date, roster, tiers) and rerun.

## Deploy to Vercel

1. Make this folder its own git repository and push it to GitHub:
   ```bash
   cd cargo_tower
   git init && git add . && git commit -m "Cargo Control Tower prototype"
   gh repo create cargo-control-tower --private --source . --push   # or create the repo on github.com and push
   ```
   `.venv/`, `.next/`, `node_modules/` and `.env*` are git-ignored; `public/data/` and `public/vision/` are committed on purpose.
2. In Vercel: **Add New -> Project -> Import** the repo. No extra configuration is needed. Vercel detects Next.js and runs `npm run build`.
3. Optional: to enable live vision evaluation on page 4, add an environment variable
   `ANTHROPIC_API_KEY` in **Project Settings -> Environment Variables**, then redeploy.
   Without it, page 4 shows the precomputed results.

### About the live vision route

`POST /api/vision-eval` with `{ "id": "img_07" }` sends one committed test image to
Claude (`claude-opus-5-5`, structured JSON output, low effort, server-side refusal fallback
enabled), scores the answer with the same rules as `analytics/vision_eval.py`, and asks Claude to grade
the free-text damage report against the rubric (LLM-as-judge). Only the 40 committed images can be
evaluated (no uploads), so a public deployment can't be used to spend the key on arbitrary images.
Each click costs two API calls, and anyone with the URL can re-run the 40 images, so set a monthly spend limit on the key.

## Honest caveats (worth saying in an interview)

- **Synthetic data:** everything is synthetic. The data generators contain the "true" relationships, which is why some
  checks (for example the delay-risk oracle ceiling and the OLS coefficients) can be compared with ground truth.
- **Page 1 prediction band:** the nominal 80% band covers about 78% out-of-sample. Calibration uses the most recent week of
  backtest errors because volatility rises into peak season.
- **Page 1 delay risk:** at the rule of thumb's recall, the model barely beats the rule. Even the true probabilities only
  reach about 38% precision there. The model's value is ranking: at tighter thresholds it reaches precision a single rule
  cannot.
- **Page 4 precomputed results:** these come from two *simulated* model profiles and a rule-based judge. The live route evaluates a real model.
