"""
Simulator module for Decentralized EV Fast-Charger Coordination (OptiQ).

Supports two operating modes:
  - Single-station  (legacy): pass a ChargingStation directly.
  - Multi-station  (new):     pass a StationNetwork; agents are routed across
    stations by priority, preemption, and divert-to-next-station reservation.

Tick pipeline (multi-station mode)
───────────────────────────────────
1.  Inject newly arriving agents (each assigned to the nearest station).
2.  Move all agents one step along the road toward their target station.
3.  Network runs per-station decentralized negotiation rounds → agents
    self-assign reserved slots by urgency score.
4.  Dock agents that have arrived at their target station and hold a
    reservation or a freshly self-assigned slot.
5.  Network ticks every station (inbox processing, power allocation, etc.).
6.  Detect agents that have exhausted patience → divert to next station.
7.  Archive completed / terminal agents.
8.  Log metrics.
"""

from typing import List, Dict, Any, Optional, Union

from agents.ev_agent import EVAgent
from station.charging_station import ChargingStation
from station.station_network import StationNetwork
from metrics.logger import MetricsLogger


class Simulator:
    """
    Decentralized multi-agent simulation coordinator.

    Parameters
    ----------
    station : ChargingStation | None
        Legacy single-station mode.  Ignored when `network` is provided.
    network : StationNetwork | None
        Multi-station mode.  When provided, `station` is added to it if not
        already registered.
    logger : MetricsLogger | None
        Metrics sink; created automatically if omitted.
    tick_duration_minutes : float
        Real-world minutes per simulation tick (default 1).
    """

    def __init__(
        self,
        station: Optional[ChargingStation] = None,
        network: Optional[StationNetwork] = None,
        logger: Optional[MetricsLogger] = None,
        tick_duration_minutes: float = 1.0,
    ):
        self.logger = logger or MetricsLogger()
        self.tick_duration_minutes = tick_duration_minutes
        self.current_tick = 0
        self.active_agents: List[EVAgent] = []
        self.completed_agents: List[EVAgent] = []
        self.incoming_schedule: List[Dict[str, Any]] = []

        # ── Mode selection ─────────────────────────────────────────────────
        if network is not None:
            self.network = network
            # Keep a convenience reference to the first station (for legacy callers)
            self.station = network.stations[0] if network.stations else None
        else:
            # Legacy single-station: wrap in a minimal network
            _station = station or ChargingStation(num_bays=4, p_max=150.0)
            self.network = StationNetwork(preemption_enabled=True)
            self.network.add_station(_station)
            self.station = _station

    # ── Scenario loading ──────────────────────────────────────────────────────

    def load_scenario(self, scenario_data: List[Dict[str, Any]]) -> None:
        """
        Load an EV arrival schedule.

        Each entry may optionally include 'station_id'; if absent the agent is
        assigned to the nearest station at injection time.
        """
        self.incoming_schedule = list(scenario_data)

    # ── Internal helpers ──────────────────────────────────────────────────────

    def _nearest_station_id(self, distance_km: float) -> Any:
        """Return the station_id of the station closest to `distance_km` on the road."""
        if not self.network.stations:
            return 0
        return min(
            self.network.stations,
            key=lambda st: abs(st.location_km - distance_km),
        ).station_id

    # ── Main tick ─────────────────────────────────────────────────────────────

    def step(self) -> None:
        """
        Execute a single simulation tick.
        """
        time_step_hours = self.tick_duration_minutes / 60.0

        # ── 1. Inject new arrivals ─────────────────────────────────────────
        new_arrivals = [
            ev for ev in self.incoming_schedule
            if ev["arrival_tick"] == self.current_tick
        ]
        for data in new_arrivals:
            # Determine which station this agent targets
            target_sid = data.get(
                "station_id",
                self._nearest_station_id(data.get("distance_to_station", 0.0)),
            )
            agent = EVAgent(
                agent_id=data["agent_id"],
                battery_level=data["battery_level"],
                distance_to_station=data["distance_to_station"],
                speed=data.get("speed", 60.0),
                reputation=data.get("reputation", 1.0),
                power_request=data.get("power_request", 50.0),
                station_id=target_sid,
                selfish=data.get("selfish", False),
                will_no_show=data.get("will_no_show", False),
            )
            self.active_agents.append(agent)

        # ── 2. Move all active agents ──────────────────────────────────────
        for agent in self.active_agents:
            agent.tick(time_step_hours)

        # ── 3. Decentralized negotiation (per-station, priority-based) ─────
        self.network.run_negotiation_round(self.active_agents, tick=self.current_tick)

        # ── 4. Dock agents that have arrived at their reserved/assigned station
        for agent in self.active_agents:
            if agent.status in ("reserved", "charging"):
                target_station = self.network.get_station(agent.station_id)
                if target_station and agent.at_station():
                    target_station.dock_agent(agent)

        # ── 5. Advance every station (inbox → expire reservations → power) ─
        self.network.tick(time_step_hours)

        # ── 6. Divert agents that have run out of patience ────────────────
        for agent in list(self.active_agents):
            if agent.should_divert():
                alts = self.network.find_alternate_stations(
                    agent, exclude_station_id=agent.station_id
                )
                if not alts or all(a["available_bays"] == 0 for a in alts):
                    # Nowhere to go — keep waiting (patience reset so it doesn't loop)
                    agent.seek_ticks = 0
                # find_alternate_stations already reserved & redirected if possible

        # ── 7. Archive terminal agents ─────────────────────────────────────
        for agent in list(self.active_agents):
            if agent.status in ("completed", "no_show", "diverted"):
                self.active_agents.remove(agent)
                self.completed_agents.append(agent)

        # ── 8. Log metrics ────────────────────────────────────────────────
        # Use the first station for legacy logger interface; log total network load
        primary = self.network.stations[0] if self.network.stations else self.station
        self.logger.log_tick(
            tick=self.current_tick,
            station=primary,
            active_agents=self.active_agents,
            completed_agents=self.completed_agents,
        )

        self.current_tick += 1

    # ── Run helpers ───────────────────────────────────────────────────────────

    def run(self, total_ticks: int = 120) -> MetricsLogger:
        """Run the simulation for `total_ticks` ticks. Returns the logger."""
        for _ in range(total_ticks):
            self.step()
        return self.logger

    # ── Convenience accessors ─────────────────────────────────────────────────

    @property
    def network_summary(self) -> Dict[str, Any]:
        """Aggregate summary across all stations in the network."""
        return self.network.network_summary()
