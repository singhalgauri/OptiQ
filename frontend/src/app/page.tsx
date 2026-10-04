"use client";

import SimMap from "@/components/SimMap";

export default function Home() {
  return (
    <main className="flex flex-col min-h-screen bg-slate-950">
      {/* ── Header ──────────────────────────────────────────────────── */}
      <header className="flex items-center justify-between px-8 py-4 border-b border-slate-800">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-400 to-violet-500 flex items-center justify-center text-white font-bold text-sm shadow-lg">
            ⚡
          </div>
          <div>
            <h1 className="text-lg font-bold text-white leading-none">OptiQ</h1>
            <p className="text-xs text-slate-400 leading-none mt-0.5">
              EV Charging Coordination
            </p>
          </div>
        </div>

        <div className="flex items-center gap-6 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Simulation Live
          </span>
          <span className="hidden sm:flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-sky-400" />
            Town Square A
          </span>
          <span className="hidden sm:flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-violet-400" />
            Town Square B
          </span>
          <span className="hidden md:flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-yellow-400" />
            Tollbooth
          </span>
        </div>
      </header>

      {/* ── Visualization ───────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col items-center justify-start px-4 py-6 gap-4">
        {/* Map container — horizontally scrollable on small screens */}
        <div className="w-full overflow-x-auto">
          <div className="min-w-[900px]">
            <SimMap />
          </div>
        </div>

        {/* ── Info cards ─────────────────────────────────────────────── */}
        <div className="w-full max-w-[1400px] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: "🔀",
              title: "Intersection A",
              desc: "Left 4-way intersection with traffic signals, crosswalks, north/south arms, and 3 EV fast-charging bays on the northern arm.",
              accent: "from-sky-500/20 to-sky-600/5 border-sky-500/30",
            },
            {
              icon: "🛣️",
              title: "Connecting Highway",
              desc: "Two-lane directed highway. Top lane runs east (A→B), bottom lane west (B→A). Each lane is a traversable graph edge.",
              accent: "from-amber-500/20 to-amber-600/5 border-amber-500/30",
            },
            {
              icon: "➕",
              title: "Cross Road",
              desc: "Vertical road bisecting the highway at the midpoint. North and south arms create a perpendicular intersection for future routing.",
              accent: "from-emerald-500/20 to-emerald-600/5 border-emerald-500/30",
            },
            {
              icon: "🔀",
              title: "Intersection B",
              desc: "Right 4-way intersection with traffic signals, crosswalks, north/south arms, and 3 EV fast-charging bays on the northern arm.",
              accent: "from-violet-500/20 to-violet-600/5 border-violet-500/30",
            },
          ].map((card) => (
            <div
              key={card.title}
              className={`rounded-xl p-4 bg-gradient-to-br ${card.accent} border backdrop-blur`}
            >
              <div className="text-2xl mb-2">{card.icon}</div>
              <h2 className="font-semibold text-sm text-white mb-1">
                {card.title}
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                {card.desc}
              </p>
            </div>
          ))}
        </div>

        {/* ── Agent integration note ─────────────────────────────────── */}
        <div className="w-full max-w-[1400px] rounded-xl p-4 bg-slate-900/60 border border-slate-700/60 text-xs text-slate-400 leading-relaxed">
          <span className="text-sky-400 font-semibold">Agent Integration Ready · </span>
          The road is modelled as a directed weighted graph (
          <code className="font-mono text-sky-300 mx-0.5">roadGraph.ts</code>).
          Each node carries pixel coordinates, type, and capacity. Edges expose
          distance (m), speed limit (km/h), and travel time (s). Use{" "}
          <code className="font-mono text-sky-300 mx-0.5">shortestPath()</code>{" "}
          (Dijkstra) or supply custom cost functions for A* integration with the
          Python EVAgent urgency scores. WebSocket hooks for live agent state
          injection are available at{" "}
          <code className="font-mono text-sky-300 mx-0.5">simulationEngine.ts</code>.
        </div>
      </div>
    </main>
  );
}
