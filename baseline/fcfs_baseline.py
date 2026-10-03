"""
FCFS Baseline Simulator module (Run A) for comparison with Decentralized system (Run B).

Simulates standard uncoordinated public EV charging:
- First-Come-First-Served (FCFS) queue order without urgency awareness.
- No grid-aware power throttling: agents charge at unmanaged maximum request,
  leading to local transformer thermal limit breaches (grid overload events).
"""

from typing import List, Dict, Any, Optional
from agents.ev_agent import EVAgent
from station.charging_station import ChargingStation
from metrics.logger import MetricsLogger


class FCFSSimulator:
    """
    Simulates the uncoordinated First-Come-First-Served baseline (Run A).
    """

    def __init__(
        self,
        num_bays: int = 4,
        p_max: float = 150.0,
        logger: Optional[MetricsLogger] = None,
        tick_duration_minutes: float = 1.0,
    ):
        self.station = ChargingStation(num_bays=num_bays, p_max=p_max)
        self.logger = logger or MetricsLogger(system_name="Baseline (FCFS)")
        self.tick_duration_minutes = tick_duration_minutes
        self.current_tick = 0
        self.fifo_queue: List[EVAgent] = []
        self.active_chargers: List[EVAgent] = []
        self.completed_agents: List[EVAgent] = []
        self.incoming_schedule: List[Dict[str, Any]] = []

    def load_scenario(self, scenario_data: List[Dict[str, Any]]) -> None:
        """Loads EV arrival schedule."""
        self.incoming_schedule = list(scenario_data)

    def step(self) -> None:
        """
        Executes a single tick of the FCFS baseline simulation:
        1. Injects arriving agents directly into FIFO queue upon arrival.
        2. Assigns available bays strictly in first-come order.
        3. Supplies full requested power without grid-aware splitting (causing grid overloads).
        4. Logs metrics.
        """
        time_step_hours = self.tick_duration_minutes / 60.0

        # 1. New arrivals join the back of the queue
        new_arrivals = [ev for ev in self.incoming_schedule if ev["arrival_tick"] == self.current_tick]
        for data in new_arrivals:
            agent = EVAgent(
                agent_id=data["agent_id"],
                battery_level=data["battery_level"],
                distance_to_station=0.0,  # Arrived at station physical queue
                speed=data.get("speed", 60.0),
                reputation=data.get("reputation", 1.0),
                power_request=data.get("power_request", 50.0),
            )
            agent.status = "waiting"
            self.fifo_queue.append(agent)
            self.logger.register_agent_arrival(
                agent_id=agent.agent_id,
                battery=agent.battery_level,
                urgency=1.0 - agent.battery_level,
                arrival_tick=self.current_tick,
            )

        # 2. Dock available bays in strict FIFO order
        while len(self.active_chargers) < self.station.num_bays and self.fifo_queue:
            next_agent = self.fifo_queue.pop(0)
            next_agent.status = "charging"
            # In unmanaged baseline, agent receives full requested power regardless of grid cap
            next_agent.allocated_power = next_agent.power_request
            self.active_chargers.append(next_agent)

        # 3. Simulate charging and detect grid overloads
        total_requested = sum(ag.power_request for ag in self.active_chargers)
        for agent in self.active_chargers:
            agent.tick(time_step_hours)

        # 4. Release finished sessions
        finished = [ag for ag in self.active_chargers if ag.status == "completed" or ag.battery_level >= 0.8]
        for ag in finished:
            ag.status = "completed"
            self.active_chargers.remove(ag)
            self.completed_agents.append(ag)

        # 5. Log tick metrics
        self.station.active_chargers = self.active_chargers
        self.logger.log_tick(
            tick=self.current_tick,
            station=self.station,
            active_agents=self.fifo_queue + self.active_chargers,
            completed_agents=self.completed_agents,
            requested_power_override=total_requested,
        )

        self.current_tick += 1

    def run(self, total_ticks: int = 120) -> MetricsLogger:
        """Runs the FCFS baseline simulation for specified ticks."""
        for _ in range(total_ticks):
            self.step()
        return self.logger
