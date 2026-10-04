"use client";

import { useEffect, useRef, useState } from "react";
import type { LogEvent, AgentState, StationState } from "@/lib/agentSimTypes";

// ── Log entry colors ──────────────────────────────────────────────────────────

function logColor(type: LogEvent["type"]): string {
  switch (type) {
    case "preemption":   return "#f472b6"; // pink
    case "diversion":   return "#fb923c"; // orange
    case "charging":    return "#34d399"; // emerald
    case "negotiation": return "#38bdf8"; // sky
    case "waiting":     return "#facc15"; // yellow
    case "en_route":    return "#94a3b8"; // slate
    case "completed":   return "#a78bfa"; // purple
    case "no_show":     return "#ef4444"; // red
    case "diverted":    return "#f59e0b"; // amber
    case "system":      return "#64748b"; // muted
    default:            return "#94a3b8";
  }
}

function logIcon(type: LogEvent["type"]): string {
  switch (type) {
    case "preemption":   return "⚡";
    case "diversion":   return "🔀";
    case "charging":    return "🔋";
    case "negotiation": return "🤝";
    case "waiting":     return "⏳";
    case "en_route":    return "🚗";
    case "completed":   return "✅";
    case "no_show":     return "❌";
    case "diverted":    return "↗️";
    case "system":      return "🖥";
    default:            return "•";
  }
}

// ── Station Queue Card ─────────────────────────────────────────────────────────

function StationCard({ station, activeAgents }: {
  station: StationState;
  activeAgents: AgentState[];
}) {
  const stationAgents = activeAgents.filter(
    (a) => a.station_id === station.station_id
  );
  const waiting = stationAgents.filter((a) => a.status === "waiting")
    .sort((a, b) => b.urgency_score - a.urgency_score);
  const reserved = stationAgents.filter((a) => a.status === "reserved");
  const charging = station.active_chargers;
  const enRoute = stationAgents.filter((a) => a.status === "en_route");

  const loadPct = station.load_percentage;
  const loadColor =
    loadPct > 90 ? "#ef4444" : loadPct > 60 ? "#facc15" : "#34d399";

  return (
    <div
      style={{
        background: "rgba(15,23,42,0.75)",
        border: "1px solid rgba(56,189,248,0.25)",
        borderRadius: "10px",
        padding: "10px",
        minWidth: "220px",
        flexShrink: 0,
      }}
    >
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "8px" }}>
        <span style={{ color: "#38bdf8", fontWeight: 700, fontSize: "11px", fontFamily: "monospace" }}>
          ⚡ {station.station_id} (3 Bays)
        </span>
        <span style={{ fontSize: "9px", color: loadColor, fontFamily: "monospace" }}>
          {loadPct.toFixed(0)}% load
        </span>
      </div>

      {/* Bay occupancy bar */}
      <div style={{ display: "flex", gap: "3px", marginBottom: "8px" }}>
        {Array.from({ length: 3 }).map((_, i) => {
          const charger = charging[i];
          const isReserved = station.reserved_slots[i] !== undefined;
          const color = charger ? "#34d399" : isReserved ? "#facc15" : "rgba(255,255,255,0.1)";
          return (
            <div
              key={i}
              title={charger ? `Bay ${i + 1}: ${charger.agent_id}` : isReserved ? `Bay ${i + 1}: Reserved` : `Bay ${i + 1}: Free`}
              style={{
                flex: 1,
                height: "6px",
                borderRadius: "3px",
                background: color,
                transition: "background 0.3s",
              }}
            />
          );
        })}
      </div>

      {/* Stats row */}
      <div style={{ display: "flex", gap: "8px", fontSize: "9px", color: "#64748b", fontFamily: "monospace", marginBottom: "6px" }}>
        <span style={{ color: "#34d399" }}>🔋{charging.length}/3</span>
        <span style={{ color: "#facc15" }}>⏳Queue:{waiting.length + reserved.length}</span>
        <span style={{ color: "#94a3b8" }}>🚗{enRoute.length}</span>
        <span style={{ color: "#60a5fa" }}>{station.current_load_kw.toFixed(0)}kW</span>
      </div>

      {/* Active chargers */}
      {charging.length > 0 && (
        <div style={{ marginBottom: "4px" }}>
          <div style={{ fontSize: "8px", color: "#34d399", fontFamily: "monospace", marginBottom: "2px" }}>CHARGING ({charging.length}/3)</div>
          {charging.map((ag) => (
            <div key={ag.agent_id} style={{ display: "flex", justifyContent: "space-between", fontSize: "8px", color: "#94a3b8", fontFamily: "monospace" }}>
              <span>{ag.agent_id}</span>
              <span style={{ color: "#34d399" }}>{(ag.battery_level * 100).toFixed(0)}%</span>
              <span>{ag.allocated_power.toFixed(0)}kW</span>
            </div>
          ))}
        </div>
      )}

      {/* Waiting queue */}
      {waiting.length > 0 && (
        <div>
          <div style={{ fontSize: "8px", color: "#facc15", fontFamily: "monospace", marginBottom: "2px" }}>QUEUE ({waiting.length})</div>
          {waiting.slice(0, 4).map((ag, i) => (
            <div key={ag.agent_id} style={{ display: "flex", gap: "6px", fontSize: "8px", fontFamily: "monospace" }}>
              <span style={{ color: "#64748b" }}>#{i + 1}</span>
              <span style={{ color: "#e2e8f0" }}>{ag.agent_id}</span>
              <span style={{ color: "#f59e0b" }}>{(ag.urgency_score * 100).toFixed(0)}u</span>
              <span style={{ color: "#94a3b8" }}>{(ag.battery_level * 100).toFixed(0)}%</span>
            </div>
          ))}
          {waiting.length > 4 && (
            <div style={{ fontSize: "8px", color: "#475569", fontFamily: "monospace" }}>+{waiting.length - 4} more</div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Log entry row ─────────────────────────────────────────────────────────────

function LogRow({ entry }: { entry: LogEvent }) {
  const color = logColor(entry.type);
  const icon = logIcon(entry.type);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: "6px",
        padding: "2px 0",
        borderBottom: "1px solid rgba(255,255,255,0.03)",
      }}
    >
      <span style={{ fontSize: "9px", color: "#475569", fontFamily: "monospace", flexShrink: 0, marginTop: "1px" }}>
        T{String(entry.tick).padStart(3, "0")}
      </span>
      <span style={{ fontSize: "10px", flexShrink: 0 }}>{icon}</span>
      <span
        style={{
          fontSize: "10px",
          fontFamily: "monospace",
          color,
          lineHeight: "1.4",
          wordBreak: "break-word",
        }}
      >
        {entry.event}
      </span>
    </div>
  );
}

// ── Filter tabs ───────────────────────────────────────────────────────────────

const FILTERS = [
  { label: "All", value: "all" },
  { label: "⚡ Negotiate", value: "negotiation" },
  { label: "🔋 Charging", value: "charging" },
  { label: "⏳ Queue", value: "waiting" },
  { label: "🔀 Network", value: "network" },
] as const;

type FilterKey = (typeof FILTERS)[number]["value"];

// ── Main AgentLogPanel ─────────────────────────────────────────────────────────

interface AgentLogPanelProps {
  tick: number;
  logs: LogEvent[];
  stations: StationState[];
  activeAgents: AgentState[];
  completedAgents: AgentState[];
  isRunning: boolean;
  isConnected: boolean;
  isDone: boolean;
  networkSummary: {
    total_preemptions: number;
    total_diversions: number;
    total_power_delivered_kwh: number;
    total_overload_events: number;
  } | null;
  onPlay: () => void;
  onPause: () => void;
  onReset: () => void;
  onSpeedChange: (ms: number) => void;
}

export default function AgentLogPanel({
  tick,
  logs,
  stations,
  activeAgents,
  completedAgents,
  isRunning,
  isConnected,
  isDone,
  networkSummary,
  onPlay,
  onPause,
  onReset,
  onSpeedChange,
}: AgentLogPanelProps) {
  const [filter, setFilter] = useState<FilterKey>("all");
  const [speed, setSpeed] = useState(300);
  const logScrollRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef(true);

  // Auto-scroll logs to top (newest entries are prepended)
  useEffect(() => {
    if (autoScrollRef.current && logScrollRef.current) {
      logScrollRef.current.scrollTop = 0;
    }
  }, [logs]);

  const filteredLogs = logs.filter((l) => {
    if (filter === "all") return true;
    if (filter === "network") return l.type === "preemption" || l.type === "diversion";
    return l.type === filter;
  });

  const handleSpeedChange = (ms: number) => {
    setSpeed(ms);
    onSpeedChange(ms);
  };

  const chargingCount = activeAgents.filter((a) => a.status === "charging").length;
  const waitingCount = activeAgents.filter((a) => a.status === "waiting").length;
  const reservedCount = activeAgents.filter((a) => a.status === "reserved").length;
  const enRouteCount = activeAgents.filter((a) => a.status === "en_route").length;

  return (
    <div
      style={{
        background: "rgba(2, 6, 23, 0.97)",
        border: "1px solid rgba(56, 189, 248, 0.2)",
        borderRadius: "12px",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        height: "340px",
        boxShadow: "0 -4px 24px rgba(0,0,0,0.5)",
      }}
    >
      {/* ── Header bar ── */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          padding: "8px 14px",
          borderBottom: "1px solid rgba(56,189,248,0.15)",
          background: "rgba(15,23,42,0.9)",
          flexShrink: 0,
          flexWrap: "wrap",
        }}
      >
        {/* Title */}
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          <div
            style={{
              width: "8px",
              height: "8px",
              borderRadius: "50%",
              background: isConnected ? (isDone ? "#a78bfa" : isRunning ? "#34d399" : "#facc15") : "#ef4444",
              boxShadow: isRunning ? "0 0 8px #34d399" : "none",
              animation: isRunning ? "pulse 1s infinite" : "none",
            }}
          />
          <span style={{ color: "#38bdf8", fontWeight: 700, fontSize: "11px", fontFamily: "monospace" }}>
            AGENT NEGOTIATION LOG
          </span>
          <span style={{ color: "#475569", fontSize: "10px", fontFamily: "monospace" }}>
            T{String(tick).padStart(3, "0")} {isDone ? "● DONE" : isConnected ? "" : "● OFFLINE"}
          </span>
        </div>

        {/* Stats pills */}
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          {[
            { label: "🚗 Route", count: enRouteCount, color: "#94a3b8" },
            { label: "⏳ Queue", count: waitingCount + reservedCount, color: "#facc15" },
            { label: "🔋 Charge", count: chargingCount, color: "#34d399" },
            { label: "✅ Done", count: completedAgents.length, color: "#a78bfa" },
          ].map(({ label, count, color }) => (
            <div
              key={label}
              style={{
                padding: "2px 7px",
                borderRadius: "20px",
                background: "rgba(255,255,255,0.04)",
                border: `1px solid ${color}33`,
                fontSize: "9px",
                fontFamily: "monospace",
                color,
              }}
            >
              {label} {count}
            </div>
          ))}
          {networkSummary && (
            <>
              <div style={{ padding: "2px 7px", borderRadius: "20px", background: "rgba(255,255,255,0.04)", border: "1px solid #f472b633", fontSize: "9px", fontFamily: "monospace", color: "#f472b6" }}>
                ⚡ Preempt {networkSummary.total_preemptions}
              </div>
              <div style={{ padding: "2px 7px", borderRadius: "20px", background: "rgba(255,255,255,0.04)", border: "1px solid #fb923c33", fontSize: "9px", fontFamily: "monospace", color: "#fb923c" }}>
                🔀 Divert {networkSummary.total_diversions}
              </div>
            </>
          )}
        </div>

        {/* Spacer */}
        <div style={{ flex: 1 }} />

        {/* Speed control */}
        <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
          <span style={{ fontSize: "9px", color: "#475569", fontFamily: "monospace" }}>SPEED</span>
          {[
            { label: "0.5×", ms: 600 },
            { label: "1×", ms: 300 },
            { label: "2×", ms: 150 },
            { label: "4×", ms: 75 },
          ].map(({ label, ms }) => (
            <button
              key={ms}
              onClick={() => handleSpeedChange(ms)}
              style={{
                padding: "2px 6px",
                borderRadius: "4px",
                fontSize: "9px",
                fontFamily: "monospace",
                border: "1px solid rgba(255,255,255,0.1)",
                background: speed === ms ? "rgba(56,189,248,0.2)" : "rgba(255,255,255,0.03)",
                color: speed === ms ? "#38bdf8" : "#475569",
                cursor: "pointer",
              }}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Play/Pause/Reset */}
        <div style={{ display: "flex", gap: "4px" }}>
          <button
            id="sim-play-btn"
            onClick={isRunning ? onPause : onPlay}
            disabled={isDone && !isConnected}
            style={{
              padding: "4px 12px",
              borderRadius: "6px",
              fontSize: "10px",
              fontFamily: "monospace",
              fontWeight: 700,
              border: "1px solid rgba(52,211,153,0.4)",
              background: isRunning ? "rgba(239,68,68,0.15)" : "rgba(52,211,153,0.15)",
              color: isRunning ? "#ef4444" : "#34d399",
              cursor: "pointer",
            }}
          >
            {isRunning ? "⏸ PAUSE" : "▶ PLAY"}
          </button>
          <button
            id="sim-reset-btn"
            onClick={onReset}
            style={{
              padding: "4px 10px",
              borderRadius: "6px",
              fontSize: "10px",
              fontFamily: "monospace",
              border: "1px solid rgba(100,116,139,0.3)",
              background: "rgba(255,255,255,0.03)",
              color: "#64748b",
              cursor: "pointer",
            }}
          >
            ↺ RESET
          </button>
        </div>
      </div>

      {/* ── Body: station cards + log ── */}
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>

        {/* Station queue cards (left panel) */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "6px",
            padding: "8px",
            overflowY: "auto",
            borderRight: "1px solid rgba(56,189,248,0.1)",
            minWidth: "240px",
            maxWidth: "480px",
            flexShrink: 0,
          }}
        >
          <div style={{ fontSize: "8px", color: "#475569", fontFamily: "monospace", marginBottom: "2px", letterSpacing: "0.08em" }}>
            STATION STATUS & QUEUES
          </div>
          {stations.length === 0 ? (
            <div style={{ fontSize: "9px", color: "#334155", fontFamily: "monospace", textAlign: "center", marginTop: "20px" }}>
              {isConnected ? "Awaiting scenario..." : "⚠ Server offline\nStart: python api/simulation_server.py"}
            </div>
          ) : (
            stations.map((st) => (
              <StationCard key={st.station_id} station={st} activeAgents={activeAgents} />
            ))
          )}
        </div>

        {/* Log panel (right) */}
        <div style={{ display: "flex", flexDirection: "column", flex: 1, overflow: "hidden" }}>
          {/* Filter tabs */}
          <div
            style={{
              display: "flex",
              gap: "2px",
              padding: "4px 8px",
              borderBottom: "1px solid rgba(255,255,255,0.04)",
              flexShrink: 0,
            }}
          >
            {FILTERS.map(({ label, value }) => (
              <button
                key={value}
                onClick={() => setFilter(value)}
                style={{
                  padding: "2px 8px",
                  borderRadius: "4px",
                  fontSize: "9px",
                  fontFamily: "monospace",
                  border: "none",
                  background: filter === value ? "rgba(56,189,248,0.15)" : "transparent",
                  color: filter === value ? "#38bdf8" : "#475569",
                  cursor: "pointer",
                }}
              >
                {label}
              </button>
            ))}
            <div style={{ flex: 1 }} />
            <span style={{ fontSize: "9px", color: "#334155", fontFamily: "monospace", alignSelf: "center" }}>
              {filteredLogs.length} entries
            </span>
          </div>

          {/* Scrollable log entries */}
          <div
            ref={logScrollRef}
            onScroll={(e) => {
              autoScrollRef.current = (e.currentTarget.scrollTop < 20);
            }}
            style={{
              flex: 1,
              overflowY: "auto",
              padding: "4px 10px",
            }}
          >
            {filteredLogs.length === 0 ? (
              <div style={{ color: "#334155", fontSize: "9px", fontFamily: "monospace", textAlign: "center", marginTop: "30px" }}>
                {isConnected ? "No events yet. Press ▶ PLAY to start." : "⚠ Server offline — run: python api/simulation_server.py"}
              </div>
            ) : (
              filteredLogs.map((entry, i) => (
                <LogRow key={`${entry.tick}-${i}`} entry={entry} />
              ))
            )}
          </div>
        </div>
      </div>

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.4; }
        }
        ::-webkit-scrollbar { width: 4px; height: 4px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: rgba(56,189,248,0.2); border-radius: 2px; }
      `}</style>
    </div>
  );
}
