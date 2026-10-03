"""
Simulator module for Decentralized EV Fast-Charger Coordination (OptiQ).

Coordinates the tick-based simulation loop where independent EV agents negotiate
priority and power allocation locally without any central dispatcher.
"""

from typing import List, Dict, Any, Optional
from agents.ev_agent import EVAgent
from station.charging_station import ChargingStation
from metrics.logger import MetricsLogger


class Simulator:
    """
    Decentralized multi-agent simulation coordinator.
    """

    def __init__(
        self,
        station: Optional[ChargingStation] = None,
        logger: Optional[MetricsLogger] = None,
        tick_duration_minutes: float = 1.0,
    ):
        self.station = station or ChargingStation(num_bays=4, p_max=150.0)
        self.logger = logger or MetricsLogger()
        self.tick_duration_minutes = tick_duration_minutes
        self.current_tick = 0
        self.active_agents: List[EVAgent] = []
        self.completed_agents: List[EVAgent] = []
        self.incoming_schedule: List[Dict[str, Any]] = []

    def load_scenario(self, scenario_data: List[Dict[str, Any]]) -> None:
        """Loads an EV arrival schedule into the simulator."""
        self.incoming_schedule = list(scenario_data)

    def step(self) -> None:
        """
        Executes a single simulation tick:
        1. Injects arriving EV agents.
        2. Agents broadcast status and listen within range.
        3. Decentralized slot self-assignment based on consensus rules.
        4. Docking eligible agents into available bays.
        5. Grid-aware power allocation at the station.
        6. State updates and metric logging.
        """
        time_step_hours = self.tick_duration_minutes / 60.0

        # 1. Check for newly arriving agents
        new_arrivals = [ev for ev in self.incoming_schedule if ev["arrival_tick"] == self.current_tick]
        for data in new_arrivals:
            agent = EVAgent(
                agent_id=data["agent_id"],
                battery_level=data["battery_level"],
                distance_to_station=data["distance_to_station"],
                speed=data.get("speed", 60.0),
                reputation=data.get("reputation", 1.0),
                power_request=data.get("power_request", 50.0),
            )
            self.active_agents.append(agent)

        # 2. Advance movement of agents en route
        for agent in self.active_agents:
            agent.tick(time_step_hours)

        # 3. Filter candidates within communication range of the station
        candidates = [
            ag for ag in self.active_agents
            if ag.distance_to_station <= self.station.broadcast_range and ag.status in ("en_route", "waiting")
        ]

        # 4. Exchange broadcasts among agents (Step 2)
        broadcasts = [ag.broadcast_state() for ag in candidates]

        # 5. Decentralized slot assignment (Step 3)
        available_bays = self.station.available_bays
        for agent in candidates:
            # Agents evaluate slot self-assignment based on shared consensus
            assigned = agent.evaluate_slot_assignment(broadcasts, available_bays)
            if assigned and agent.distance_to_station <= 0.1:
                self.station.dock_agent(agent)

        # 6. Grid-aware station tick & power splitting (Step 4 & Step 5)
        self.station.tick(time_step_hours)

        # 7. Move completed agents to archive
        for agent in list(self.active_agents):
            if agent.status == "completed":
                self.active_agents.remove(agent)
                self.completed_agents.append(agent)

        # 8. Log metrics for the tick
        self.logger.log_tick(
            tick=self.current_tick,
            station=self.station,
            active_agents=self.active_agents,
            completed_agents=self.completed_agents,
        )

        self.current_tick += 1

    def run(self, total_ticks: int = 120) -> MetricsLogger:
        """Runs the simulation for a predetermined number of ticks."""
        for _ in range(total_ticks):
            self.step()
        return self.logger
