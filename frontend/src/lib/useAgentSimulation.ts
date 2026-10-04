/**
 * useAgentSimulation.ts
 * React hook that drives the Python OptiQ multi-agent simulation.
 *
 * Architecture:
 *   1. On mount, calls GET /scenario to initialize and fetch the scenario config.
 *   2. On each tick interval, calls GET /tick to advance one simulation step.
 *   3. Accumulates agent states, station states, and log events into React state.
 *   4. Exposes controls: play/pause, reset, change speed, change scenario params.
 */

"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import type {
  AgentState,
  StationState,
  LogEvent,
  SimTickResponse,
  ScenarioResponse,
} from "./agentSimTypes";

const API_BASE = "http://localhost:8765";

export interface AgentSimState {
  tick: number;
  activeAgents: AgentState[];
  completedAgents: AgentState[];
  stations: StationState[];
  logs: LogEvent[];
  isRunning: boolean;
  isConnected: boolean;
  isDone: boolean;
  networkSummary: SimTickResponse["network_summary"] | null;
  scenarioConfig: ScenarioResponse["config"] | null;
}

export interface AgentSimControls {
  play: () => void;
  pause: () => void;
  reset: () => void;
  setTickInterval: (ms: number) => void;
  initScenario: (params: {
    agents?: number;
    stations?: number;
    duration?: number;
    seed?: number;
  }) => void;
}

const MAX_LOG_ENTRIES = 200;

export function useAgentSimulation(): AgentSimState & AgentSimControls {
  const [tick, setTick] = useState(0);
  const [activeAgents, setActiveAgents] = useState<AgentState[]>([]);
  const [completedAgents, setCompletedAgents] = useState<AgentState[]>([]);
  const [stations, setStations] = useState<StationState[]>([]);
  const [logs, setLogs] = useState<LogEvent[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isDone, setIsDone] = useState(false);
  const [networkSummary, setNetworkSummary] =
    useState<SimTickResponse["network_summary"] | null>(null);
  const [scenarioConfig, setScenarioConfig] =
    useState<ScenarioResponse["config"] | null>(null);

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tickIntervalMsRef = useRef(300); // default: one tick every 300ms
  const isRunningRef = useRef(false);

  // ── API helpers ──────────────────────────────────────────────────────────────

  const initScenario = useCallback(
    async (params: {
      agents?: number;
      stations?: number;
      duration?: number;
      seed?: number;
    } = {}) => {
      const { agents = 40, stations: numSt = 2, duration = 120, seed = 42 } = params;
      try {
        const url = `${API_BASE}/scenario?agents=${agents}&stations=${numSt}&duration=${duration}&seed=${seed}`;
        const res = await fetch(url);
        if (!res.ok) throw new Error("Network error");
        const data: ScenarioResponse = await res.json();
        setScenarioConfig(data.config);
        setIsConnected(true);
        setIsDone(false);
        setTick(0);
        setActiveAgents([]);
        setCompletedAgents([]);
        setStations([]);
        setLogs([
          {
            type: "system",
            tick: 0,
            event: `Scenario initialized: ${data.config.num_agents} agents, ${data.config.num_stations} stations, seed=${data.config.seed}`,
          },
        ]);
      } catch {
        setIsConnected(false);
        setLogs((prev) => [
          {
            type: "system",
            tick: 0,
            event: "⚠ Python simulation server offline. Start: python api/simulation_server.py",
          },
          ...prev.slice(0, MAX_LOG_ENTRIES - 1),
        ]);
      }
    },
    []
  );

  const advanceTick = useCallback(async () => {
    if (!isRunningRef.current) return;
    try {
      const res = await fetch(`${API_BASE}/tick`);
      if (!res.ok) throw new Error("Tick failed");
      const data: SimTickResponse = await res.json();

      setTick(data.tick);
      setActiveAgents(data.active_agents);
      setCompletedAgents(data.completed_agents);
      setStations(data.stations);
      setNetworkSummary(data.network_summary);
      setIsDone(data.is_done);
      setIsConnected(true);

      // Merge logs: network events first (more important), then negotiation
      const newEntries: LogEvent[] = [
        ...data.network_events,
        ...data.negotiation_logs,
      ];

      if (newEntries.length > 0) {
        setLogs((prev) => {
          const combined = [...newEntries.reverse(), ...prev];
          return combined.slice(0, MAX_LOG_ENTRIES);
        });
      }

      if (data.is_done) {
        setIsRunning(false);
        isRunningRef.current = false;
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
        setLogs((prev) => [
          {
            type: "system",
            tick: data.tick,
            event: `Simulation complete! ${data.completed_agents.length} agents processed.`,
          },
          ...prev.slice(0, MAX_LOG_ENTRIES - 1),
        ]);
      }
    } catch {
      setIsConnected(false);
    }
  }, []);

  const play = useCallback(() => {
    if (isRunningRef.current) return;
    setIsRunning(true);
    isRunningRef.current = true;
    intervalRef.current = setInterval(advanceTick, tickIntervalMsRef.current);
  }, [advanceTick]);

  const pause = useCallback(() => {
    setIsRunning(false);
    isRunningRef.current = false;
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const reset = useCallback(async () => {
    pause();
    try {
      await fetch(`${API_BASE}/reset`);
      setTick(0);
      setActiveAgents([]);
      setCompletedAgents([]);
      setStations([]);
      setIsDone(false);
      setLogs([
        { type: "system", tick: 0, event: "Simulation reset." },
      ]);
    } catch {
      setIsConnected(false);
    }
  }, [pause]);

  const setTickInterval = useCallback(
    (ms: number) => {
      tickIntervalMsRef.current = ms;
      if (isRunningRef.current) {
        pause();
        setTimeout(play, 50);
      }
    },
    [pause, play]
  );

  // ── Auto-init on mount ───────────────────────────────────────────────────────
  useEffect(() => {
    initScenario();
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return {
    tick,
    activeAgents,
    completedAgents,
    stations,
    logs,
    isRunning,
    isConnected,
    isDone,
    networkSummary,
    scenarioConfig,
    play,
    pause,
    reset,
    setTickInterval,
    initScenario,
  };
}
