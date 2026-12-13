"""
One command to regenerate every dataset the web app uses:

    python analytics/run_all.py

Steps: generate synthetic data -> train & backtest models -> run evals ->
write JSON into public/data/ (and the vision test images into public/vision/).
Re-running gives identical output (fixed seed, fixed AS_OF), which you can
check with `git diff public/`.
"""
import os
import sys
import time

# Small datasets train faster with a few threads; also keeps runs stable.
os.environ.setdefault("OMP_NUM_THREADS", "4")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from common import write_json  # noqa: E402
from config import AS_OF, PRODUCTIVITY_T_PER_STAFF_HOUR, SEED, SHIFTS, TIERS  # noqa: E402
import data_gen, forecast, delay_risk, agent_context, manpower, flow, vision_eval, documents, network  # noqa: E402,E401

META = {"as_of": AS_OF, "seed": SEED, "synthetic": True}


def main():
    t0 = time.time()
    print(f"Cargo Control Tower analytics  (seed={SEED}, as_of={AS_OF})")

    print("[1/7] Generating synthetic hourly volumes")
    history, future = data_gen.generate()

    print("[2/7] Page 1: forecast + rolling backtest, delay-risk model")
    fc = forecast.run(history, future)
    dr = delay_risk.run(history, future, fc)
    agent = agent_context.run(dr)  # standby roster + forwarder/airline/missing docs (own rng stream)
    meta = {**META, "tiers": TIERS, "shifts": SHIFTS, "productivity": PRODUCTIVITY_T_PER_STAFF_HOUR, "unit": "tonnes/hour"}
    write_json("early_warning.json", {"meta": meta, **fc, "delay_risk": dr, "agent": agent})

    print("[3/7] Page 2: manpower planning (Holt-Winters, statsmodels)")
    write_json("manpower.json", {"meta": {**META, "unit": "tonnes/shift"}, **manpower.run(history, future)})

    print("[4/7] Page 3: flow optimisation (slotting, ULD packing, dock queues)")
    write_json("flow.json", flow.run())

    print("[5/7] Page 4: vision model evaluation harness (writes public/vision/*.png)")
    write_json("vision_eval.json", vision_eval.run())

    print("[6/7] Page 5: document AI extraction + pre-customs validation")
    write_json("documents.json", {"meta": META, **documents.run()})

    print("[7/7] Page 6: network benchmark (OLS mix adjustment, statsmodels)")
    write_json("network.json", {"meta": META, **network.run()})

    print(f"Done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    main()
