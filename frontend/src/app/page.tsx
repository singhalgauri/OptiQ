"use client";

import { useState } from "react";
import SimMap from "@/components/SimMap";
import AgentLogPanel from "@/components/AgentLogPanel";
import { useAgentSimulation } from "@/lib/useAgentSimulation";

export default function Home() {
  const sim = useAgentSimulation();
  const [agents, setAgents] = useState(40);
  const [stations, setStations] = useState(2);
  const [duration, setDuration] = useState(120);
  const [seed, setSeed] = useState(42);

  const handleNewScenario = () => {
    sim.initScenario({ agents, stations, duration, seed });
  };

  return (
    <main className="flex flex-col min-h-screen bg-slate-950">
      {/* ── Header ──────────────────────────────────────────────────── */}
      <header className="flex items-center justify-between px-8 py-3 border-b border-slate-800 flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-400 to-violet-500 flex items-center justify-center text-white font-bold text-sm shadow-lg">
            ⚡
          </div>
          <div>
            <h1 className="text-lg font-bold text-white leading-none">OptiQ</h1>
            <p className="text-xs text-slate-400 leading-none mt-0.5">
              Decentralized EV Agent Charging Coordination
            </p>
          </div>
        </div>

        {/* Scenario controls */}
        <div className="flex items-center gap-4 flex-wrap">
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <label className="flex items-center gap-1">
              <span>Agents</span>
              <input
                id="scenario-agents"
                type="number"
                value={agents}
                onChange={(e) => setAgents(Number(e.target.value))}
                className="w-14 px-1.5 py-0.5 bg-slate-800 border border-slate-600 rounded text-white text-xs"
                min={5}
                max={80}
              />
            </label>
            <label className="flex items-center gap-1">
              <span>Stations</span>
              <input
                id="scenario-stations"
                type="number"
                value={stations}
                onChange={(e) => setStations(Number(e.target.value))}
                className="w-12 px-1.5 py-0.5 bg-slate-800 border border-slate-600 rounded text-white text-xs"
                min={1}
                max={5}
              />
            </label>
            <label className="flex items-center gap-1">
              <span>Duration</span>
              <input
                id="scenario-duration"
                type="number"
                value={duration}
                onChange={(e) => setDuration(Number(e.target.value))}
                className="w-16 px-1.5 py-0.5 bg-slate-800 border border-slate-600 rounded text-white text-xs"
                min={30}
                max={300}
              />
            </label>
            <label className="flex items-center gap-1">
              <span>Seed</span>
              <input
                id="scenario-seed"
                type="number"
                value={seed}
                onChange={(e) => setSeed(Number(e.target.value))}
                className="w-16 px-1.5 py-0.5 bg-slate-800 border border-slate-600 rounded text-white text-xs"
              />
            </label>
            <button
              id="new-scenario-btn"
              onClick={handleNewScenario}
              className="px-3 py-1 bg-sky-600/20 border border-sky-500/40 rounded text-sky-300 text-xs font-mono hover:bg-sky-600/30 transition-colors"
            >
              ↺ New Scenario
            </button>
          </div>

          {/* Status indicators */}
          <div className="flex items-center gap-4 text-xs text-slate-400">
            <span className="flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full"
                style={{
                  background: sim.isConnected
                    ? sim.isRunning ? "#34d399" : "#facc15"
                    : "#ef4444",
                  boxShadow: sim.isRunning ? "0 0 6px #34d399" : "none",
                  animation: sim.isRunning ? "pulse 1s infinite" : "none",
                }}
              />
              {sim.isConnected
                ? sim.isDone
                  ? "Simulation Done"
                  : sim.isRunning
                  ? `Running T${sim.tick}`
                  : `Ready T${sim.tick}`
                : "Backend Offline"}
            </span>
            <span className="hidden sm:flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-sky-400" />
              Station A (CS_01)
            </span>
            <span className="hidden sm:flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-violet-400" />
              Station B (CS_02)
            </span>
          </div>
        </div>
      </header>

      {/* ── Network summary bar ────────────────────────────────────── */}
      {sim.networkSummary && (
        <div className="flex items-center gap-6 px-8 py-2 bg-slate-900/50 border-b border-slate-800/50 text-xs font-mono overflow-x-auto">
          {sim.stations.map((st) => (
            <div key={st.station_id} className="flex items-center gap-3 shrink-0">
              <span className="text-sky-400">{st.station_id}</span>
              <span className="text-slate-400">
                {st.num_bays - st.available_bays}/{st.num_bays} bays
              </span>
              <div className="w-20 h-1.5 bg-slate-700 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${st.load_percentage}%`,
                    background: st.load_percentage > 90 ? "#ef4444" : st.load_percentage > 60 ? "#facc15" : "#34d399",
                  }}
                />
              </div>
              <span className="text-slate-500">{st.load_percentage.toFixed(0)}%</span>
              <span className="text-emerald-400">{st.current_load_kw.toFixed(0)} kW</span>
            </div>
          ))}
          <div className="ml-auto flex items-center gap-4 shrink-0">
            <span className="text-pink-400">⚡ {sim.networkSummary.total_preemptions} preemptions</span>
            <span className="text-orange-400">🔀 {sim.networkSummary.total_diversions} diversions</span>
            <span className="text-violet-400">⚙ {sim.networkSummary.total_overload_events} overloads</span>
            <span className="text-emerald-400">⚡ {sim.networkSummary.total_power_delivered_kwh.toFixed(1)} kWh delivered</span>
          </div>
        </div>
      )}

      {/* ── Visualization ───────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col items-center justify-start px-4 py-4 gap-4">
        {/* Map container */}
        <div className="w-full overflow-x-auto">
          <div className="min-w-[900px]">
            <SimMap
              activeAgents={sim.activeAgents}
              completedAgents={sim.completedAgents}
              stations={sim.stations}
              simTick={sim.tick}
              isConnected={sim.isConnected}
            />
          </div>
        </div>

        {/* ── Agent Log Panel (bottom) ─────────────────────────────── */}
        <div className="w-full max-w-[1400px]">
          <AgentLogPanel
            tick={sim.tick}
            logs={sim.logs}
            stations={sim.stations}
            activeAgents={sim.activeAgents}
            completedAgents={sim.completedAgents}
            isRunning={sim.isRunning}
            isConnected={sim.isConnected}
            isDone={sim.isDone}
            networkSummary={sim.networkSummary}
            onPlay={sim.play}
            onPause={sim.pause}
            onReset={sim.reset}
            onSpeedChange={sim.setTickInterval}
          />
        </div>

        {/* ── Info cards ─────────────────────────────────────────────── */}
        <div className="w-full max-w-[1400px] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: "🤖",
              title: "Agent Negotiation",
              desc: "Each car is an independent EVAgent that broadcasts urgency scores (battery, distance, reputation) and self-assigns slots in a decentralized round.",
              accent: "from-sky-500/20 to-sky-600/5 border-sky-500/30",
            },
            {
              icon: "⚡",
              title: "Preemption Logic",
              desc: "Critical-battery agents (< 12% SoC) can evict lower-priority chargers already docked. Evicted agents are re-routed to the next station.",
              accent: "from-pink-500/20 to-pink-600/5 border-pink-500/30",
            },
            {
              icon: "🔀",
              title: "Cross-Station Routing",
              desc: "When a station is full, the network auto-reserves a slot at the nearest alternate station and redirects the agent in real time.",
              accent: "from-orange-500/20 to-orange-600/5 border-orange-500/30",
            },
            {
              icon: "📊",
              title: "Scenario Generator",
              desc: "ScenarioGenerator produces reproducible multi-station EV arrival profiles with critical batteries, selfish agents (under-report SoC), and no-shows.",
              accent: "from-violet-500/20 to-violet-600/5 border-violet-500/30",
            },
          ].map((card) => (
            <div
              key={card.title}
              className={`rounded-xl p-4 bg-gradient-to-br ${card.accent} border backdrop-blur`}
            >
              <div className="text-2xl mb-2">{card.icon}</div>
              <h2 className="font-semibold text-sm text-white mb-1">{card.title}</h2>
              <p className="text-xs text-slate-400 leading-relaxed">{card.desc}</p>
            </div>
          ))}
        </div>

        {/* ── API note ─────────────────────────────────────────────── */}
        <div className="w-full max-w-[1400px] rounded-xl p-4 bg-slate-900/60 border border-slate-700/60 text-xs text-slate-400 leading-relaxed">
          <span className="text-sky-400 font-semibold">Start the Python backend · </span>
          Run{" "}
          <code className="font-mono text-sky-300 mx-0.5 px-1 bg-slate-800 rounded">
            python api/simulation_server.py
          </code>{" "}
          from the project root to enable live agent negotiation. The server exposes{" "}
          <code className="font-mono text-sky-300 mx-0.5">GET /scenario</code>,{" "}
          <code className="font-mono text-sky-300 mx-0.5">GET /tick</code>, and{" "}
          <code className="font-mono text-sky-300 mx-0.5">GET /reset</code> on port{" "}
          <code className="font-mono text-sky-300 mx-0.5">8765</code>. Each tick runs
          one complete negotiation round across all agents and stations. The ▶ PLAY
          button in the log panel drives the simulation tick-by-tick.
        </div>
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
      `}</style>
    </main>
  );
}
