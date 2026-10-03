# Decentralized EV Fast-Charger Fairness (OptiQ)

**Implementation Plan | K-Impact 2.0 — KPIT Technologies**  
*Problem Statement:* Decentralized Multi-Agent Coordination for Autonomous Logistics  
*Theme:* Energy / Mobility / AI Systems  

---

## 1. Problem Statement

Public EV fast-charging today operates on a first-come-first-served (FCFS) basis with no urgency-awareness, no cross-station coordination, and no grid-load sensitivity — leading to average wait times of 22 minutes (up to 2+ hours during peak periods), while uncoordinated charging simultaneously pushes local distribution transformers past safe thermal limits at EV penetration levels as low as 20–30%. 

**OptiQ** is a decentralized multi-agent system where EVs negotiate charging priority and power allocation directly with each other — based on real urgency and real-time grid capacity — without any central dispatcher.

---

## 2. System Architecture

Each EV is an independent agent that senses its own state (battery %, distance, reputation) and communicates only with nearby agents/stations — there is no global controller computing a ranking and issuing commands.

```
       ┌─────────────────────────────────────────────────────────────┐
       │             Charging Station (Shared Resource)              │
       │  • N bays                                                   │
       │  • Total Power Cap: P_max (grid constraint)                 │
       │  • Broadcasts: current load %, available bays               │
       └─────────────────────────────────────────────────────────────┘
                                      │
                   [ local radio / broadcast range only ]
                                      ▼
       ┌──────────────┬──────────────┬──────────────┬──────────────┐
       ▼              ▼              ▼              ▼              ▼
   EV Agent 1     EV Agent 2     EV Agent 3     EV Agent ...   EV Agent N
   • battery %    • battery %    • battery %    • battery %    • battery %
   • distance     • distance     • distance     • distance     • distance
   • reputation   • reputation   • reputation   • reputation   • reputation
   • urgency()    • urgency()    • urgency()    • urgency()    • urgency()
```

> **Key Design Rule (Genuinely Decentralized):**  
> No agent or station computes a global ranking and tells everyone what to do. Each agent independently computes its own urgency score, broadcasts it locally, observes others' broadcasts, and self-assigns based on shared visible rules — *consensus, not command*.

---

## 3. Core Algorithm

### Step 1 — Local Urgency Score Calculation
Each agent computes its own urgency score every tick:
$$\text{urgency\_score} = (w_1 \times (1 - \text{battery\_level})) + \left(w_2 \times \frac{1}{\text{distance\_to\_station}}\right) + (w_3 \times \text{reputation\_score})$$
*(Tunable default weights: $w_1 = 0.5$, $w_2 = 0.3$, $w_3 = 0.2$)*

### Step 2 — Peer Broadcast
Agents broadcast their urgency score and arrival estimate (ETA) to all agents within radio range.

### Step 3 — Decentralized Slot Assignment (No Central Arbiter)
For each agent:
1. Collect all broadcasted urgency scores within range.
2. Rank self among them.
3. If self is in the top $N$ ($N = \text{available bays}$): self-assign a slot.
4. Else: wait, or query a nearby alternate station.

### Step 4 — Grid-Aware Power Splitting (During Charging)
Once charging starts:
$$\text{total\_requested\_power} = \sum \text{power\_request}$$
- If $\text{total\_requested\_power} > P_{\max}$:
  $$\text{allocated\_power} = P_{\max} \times \left( \frac{\text{agent.urgency\_score}}{\sum \text{urgency\_scores}} \right)$$
- Else:
  $$\text{allocated\_power} = \text{agent.power\_request} \quad (\text{no constraint, full speed})$$

### Step 5 — Reputation Update (Session End or No-Show)
- If an agent reserved a slot but did not arrive: $\text{agent.reputation} \leftarrow \text{agent.reputation} - \text{penalty}$
- If an agent completed session as negotiated: $\text{agent.reputation} \leftarrow \min(\text{cap}, \text{agent.reputation} + \text{reward})$

---

## 4. Project Structure

```
OptiQ/
├── agents/
│   ├── __init__.py
│   └── ev_agent.py          # EVAgent class: battery, distance, reputation, urgency_score()
├── station/
│   ├── __init__.py
│   └── charging_station.py  # ChargingStation class: bays, power cap, allocation logic
├── simulation/
│   ├── __init__.py
│   ├── simulator.py         # Main simulation loop, tick-based
│   └── scenario_generator.py# Generates random EV arrivals, battery levels
├── baseline/
│   ├── __init__.py
│   └── fcfs_baseline.py     # First-come-first-served comparison system
├── visualization/
│   ├── __init__.py
│   ├── pygame_render.py     # Live visual simulation
│   └── charts.py            # Matplotlib comparison charts
├── metrics/
│   ├── __init__.py
│   └── logger.py            # Logs wait times, fairness, throttling events
├── main.py                  # Entry point — runs simulation + generates output
├── requirements.txt         # Dependencies
└── README.md
```

---

## 5. The Benchmark Experiment (Run A vs Run B)

**Scenario:** 20 EV agents arrive randomly over a simulated 2-hour window at a 4-bay station with a capped grid power limit ($P_{\max} = 150\text{ kW}$).

- **Run A (Baseline):** First-come-first-served, no negotiation, unmanaged grid power.
- **Run B (OptiQ):** Decentralized urgency-based negotiation + grid-aware power splitting.

### Target Performance Metrics:
1. **Critical Wait Time:** Average wait time for critical ($<15\%$ battery) agents drops significantly.
2. **Grid Thermal Stress:** Number of transformer power limit breaches reduced to zero.
3. **Fairness Score:** Positive correlation between urgency and service order (near zero in Run A).

---

## 6. Research Backing

| Finding | Source |
|---|---|
| Transformer thermal limits breached at 30% EV penetration; feeder limits at 50% | Peer-reviewed review (*IET / ScienceDirect*) |
| Up to 46% of distribution transformers may need replacement at 10–20% EV penetration | Distribution transformer case study |
| Average public charger wait = 22 minutes; some waits up to 2 hours | UK Consumer Survey, 2025 |
| Coordinated charging restored 100% EV hosting capacity without hardware upgrades | Transformer loading simulation study |
| EMS-driven coordinated charging cut transformer stress by up to 10%, line loading by 15–25% | IEEE 13-bus feeder Monte Carlo study |

---

## 7. Quickstart

### Installation
```bash
pip install -r requirements.txt
```

### Running the Head-to-Head Benchmark
```bash
python main.py
```

### Running with Real-Time Pygame Visualization
```bash
python main.py --render
```
