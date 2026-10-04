/**
 * agentSimTypes.ts
 * Shared TypeScript types for OptiQ agent simulation data coming from the Python backend.
 */

export type AgentStatus =
  | "en_route"
  | "waiting"
  | "reserved"
  | "charging"
  | "completed"
  | "no_show"
  | "diverted";

export interface AgentState {
  agent_id: string;
  status: AgentStatus;
  battery_level: number;
  claimed_battery: number;
  distance_to_station: number;
  urgency_score: number;
  reputation: number;
  power_request: number;
  allocated_power: number;
  station_id: string;
  assigned_bay: number | null;
  wait_time_ticks: number;
  charging_ticks: number;
  energy_received_kwh: number;
  selfish: boolean;
  will_no_show: boolean;
  caught_lying: boolean;
  seek_ticks: number;
}

export interface StationState {
  station_id: string;
  num_bays: number;
  available_bays: number;
  free_physical_bays: number;
  p_max: number;
  current_load_kw: number;
  load_percentage: number;
  location_km: number;
  active_chargers: AgentState[];
  reserved_slots: string[];
  waiting_queue?: AgentState[];
  overload_events: number;
  total_power_delivered_kwh: number;
}

export type LogEventType =
  | "negotiation"
  | "charging"
  | "waiting"
  | "en_route"
  | "completed"
  | "no_show"
  | "diverted"
  | "preemption"
  | "diversion"
  | "system";

export interface LogEvent {
  type: LogEventType;
  tick: number;
  event: string;
  agent_id?: string;
  station_id?: string;
  urgency?: number;
  power?: number;
  seek_ticks?: number;
  incoming?: string;
  victim?: string;
  agent?: string;
  to?: string;
}

export interface SimTickResponse {
  tick: number;
  active_agents: AgentState[];
  completed_agents: AgentState[];
  stations: StationState[];
  negotiation_logs: LogEvent[];
  network_events: LogEvent[];
  is_done: boolean;
  network_summary: {
    num_stations: number;
    total_power_delivered_kwh: number;
    total_overload_events: number;
    total_preemptions: number;
    total_diversions: number;
    stations: StationState[];
  };
}

export interface ScenarioResponse {
  status: string;
  config: {
    num_agents: number;
    num_stations: number;
    duration: number;
    seed: number;
  };
  agents: {
    agent_id: string;
    arrival_tick: number;
    battery_level: number;
    distance_to_station: number;
    speed: number;
    reputation: number;
    power_request: number;
    station_id: string;
    selfish: boolean;
    will_no_show: boolean;
  }[];
  stations: {
    station_id: string;
    location_km: number;
    num_bays: number;
    p_max: number;
    broadcast_range: number;
  }[];
}
