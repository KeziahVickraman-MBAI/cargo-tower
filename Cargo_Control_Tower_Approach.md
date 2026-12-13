# Approach: from plots to decisions

*Keziah Vickraman · MSc in Business AI, Singapore Management University*

This dashboard is not a collection of charts. It is a prototype of one idea: an air cargo terminal should find out about tomorrow's problems today, and every warning should arrive with a recommended response. Everything here runs on synthetic data, so the numbers illustrate the method, not any real operation.

## Why this matters now

SATS has set clear FY29 targets: S$8bn+ revenue, an EBITDA margin above 20% and ROE above 15%. Revenue is growing well, but margin is the harder part. In 1H FY27, revenue grew 10.1% while EBITDA grew 1.7%, putting the margin at roughly 17.4%.

Closing that gap means handling more cargo without adding people, space and equipment at the same rate. That is a decision problem before it is a technology problem. Which hours will be over capacity? Which shipments are about to miss their flight? Where should the next standby crew go? Decision intelligence is the discipline of answering those questions early enough to act.

## How the industry is changing

- **Growth is uneven.** IATA expects 2027 to be a year of selective growth. Global averages hide large differences between trade lanes, so capacity has to be planned corridor by corridor.
- **The cargo mix is shifting to harder freight.** From January to August 2026, specialised cargo grew 3.8% while general cargo grew 0.2%, and temperature-controlled shipments grew 5.3%. These flows pay for reliability and punish delay.
- **E-commerce and AI hardware are reshaping demand.** Rule changes for low-value imports are redirecting e-commerce, and AI equipment is driving time-critical shipments.
- **Data is becoming shared.** IATA's ONE Record standard is moving from pilots into production. As of December 2026, 145 organisations in 60 countries had registered and 18 were live. As shipment data becomes standard and shared, forecasting and exception management get much better inputs.
- **AI is now rated a very high-impact technology.** IATA's 2026 technology radar moved AI to "very high" impact for forecasting and build-up optimisation, and computer vision to "high" for scanning and damage detection.

## What others are doing

- **SATS, Singapore.** The Hub Handler of the Future programme, launched in October 2025, combines automation, telematics, computer vision and an AI orchestration engine. The engine uses live data and predictive analytics to allocate resources.
- **Liège Airport, Belgium.** It is laying the foundations of a terminal digital twin to anticipate disruptions before cargo arrives. It is open that this is not yet a fully deployed forecasting tool.
- **The wider industry.** Vendors are modelling turnaround times, clearance speed and slot use to surface bottlenecks, and running "what-if" rehearsals so teams don't discover a crisis in an emergency meeting.

The common thread: the leaders are moving from reporting what happened to rehearsing what could happen. This prototype follows the same path at a smaller scale.

## My decision intelligence method

I work in four steps, and each tab in this dashboard maps to one or more of them.

**1. Forecast: what is coming?**
I start with the simplest credible baseline, the same hour last week, because a model that cannot beat it is not worth deploying. I then train a gradient-boosting model on lag features (one hour, one day and one week back), rolling averages and calendar effects.
I validate it on a rolling, time-based backtest and never shuffle time, because in operations you always predict forward. In this prototype the model cuts forecast error by about 25% against the baseline (MAE 2.90 vs 3.84 tonnes per hour).
I also report an 80% prediction band. Its observed coverage is 78%, so the uncertainty is honest. Ops should staff to the top of the band, not the average.

**2. Detect: what is out of the ordinary?**
Utilisation is forecast divided by handling capacity, tiered at Watch (85%), Warning (95%) and Act (105%). Backlog accumulates whenever demand exceeds capacity.
At shipment level, a delay-risk model scores each shipment. At a 0.30 threshold it reaches 44% precision against a 14% base rate, about three times better than chance.
Dwell-time exceptions flag shipments sitting well beyond the norm for their commodity.

**3. Decide: what should we do about it?**
Every alert carries a playbook action sized to the gap, for example "call in four standby staff, prioritise time-critical AWBs, pre-alert airlines." The what-if controls (late-flight surge, peak season, absenteeism, weather) let a supervisor rehearse a decision before committing to it.

**4. Learn: did it work?**
Each intervention should be logged with its outcome so thresholds and playbooks can be tuned with the ops team. An alert that fires too often gets ignored. One that fires too late is useless.

## Where generative AI fits

I see generative AI as useful at the edges of the operation, where information is unstructured. It is not a replacement for the forecasting core.

- **Documents.** Reading air waybills, invoices and permits into a structured schema, and flagging missing or inconsistent fields before they cause a customs hold.
- **Vision, with evaluation first.** Before trusting a vision model to read labels, spot damage or estimate dimensions, I would measure it properly: precision and recall for damage, field-level accuracy for labels, and error in centimetres for dimensions. I would add an LLM-as-judge rubric and a clear deploy threshold. The Vision AI Evals tab is built that way. I'll go deeper into GenAI evaluation in my Decision Intelligence module in the January term.
- **Explanation.** Turning a model's drivers into a plain-language briefing a shift supervisor can act on in thirty seconds.

IATA's own guidance matches mine: AI in cargo needs human oversight, verified data sources and continuous error monitoring.

## Agentic workflows: from alert to action

The next step is to let AI agents do the legwork between a warning and a decision, while people keep the final say. For example:

1. The forecast flags an Act window on Tuesday at 16:00.
2. An agent checks the roster, finds who is on standby and drafts the call-in list.
3. A second agent scans the affected shipments for missing documents and drafts requests to the forwarders.
4. A third agent prepares a pre-alert to the airlines whose cargo is at risk.
5. The duty manager reviews one summary, edits it and approves. Nothing is sent without a human decision.

The guardrails matter as much as the agents: clear permissions, an audit trail for every action, and a rule that anything safety- or compliance-related always goes to a person. I built and deployed internal agents for document parsing and workflow automation at Unison, and that experience taught me that adoption depends on trust as much as on accuracy.

## What I would validate with real data

- Replace synthetic volumes with real flight schedules, bookings and ONE Record shipment events, then rerun the backtests.
- Agree alert thresholds with floor supervisors and measure alert fatigue.
- Pilot one use case with one team, measure the effect on dwell time, SLA and overtime, and only then scale it across the network.

The aim throughout is what I call making learning *exosomatic*: taking ideas out of the classroom and putting them to work on real decisions.

## Sources

- SATS, [Capital Markets Day 2024](https://www.sats.com.sg/docs/default-source/financial-reports/quarterly-reports/2024-2025/sats_capital_markets_day_2024.pdf) (FY29 targets)
- Quartr, [SATS 1H FY2027 earnings summary](https://quartr.com/events/sats-ltd-s58-h1-2027_FsQdL9C9) (margin is my calculation from reported revenue and EBITDA)
- Report.az, [IATA outlines key trends shaping air cargo in 2027](https://report.az/en/business/iata-outlines-key-trends-shaping-air-cargo-industry-in-2027) (9 December 2026)
- IATA, [2026 Air Cargo Technology Trends](https://www.iata.org/contentassets/ea370e43f1e84cf6835650c2bec61885/2026-air-cargo-technology-trends.pdf)
- Air Cargo Week, [SATS unveils Hub Handler of the Future](https://aircargoweek.com/sats-unveils-hub-handler-of-the-future/)
- STAT Times, [How digital twins are changing cargo terminal decision-making](https://www.stattimes.com/air-cargo/how-digital-twins-are-changing-cargo-terminal-decision-making-1358214)
