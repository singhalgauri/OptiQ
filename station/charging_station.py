"""
ChargingStation module for Decentralized EV Fast-Charger Coordination (OptiQ).

The Charging Station serves as a shared physical resource.
Key design rule: The station does NOT compute a global ranking or dictate slots.
Instead, it:
1. Broadcasts its physical state (available bays, current load %, local range)
2. Enforces local grid thermal constraints via Step 4 proportional power splitting.
"""

from typing import List, Dict, Any, Optional
from agents.ev_agent import EVAgent


class ChargingStation:
    """
    Represents a shared EV Fast Charging Station under local grid power constraints.

    Attributes:
        station_id (str): Unique identifier for the station.
        num_bays (int): Total number of physical charging bays (N bays).
        p_max (float): Total grid power cap in kW (transformer thermal constraint).
        broadcast_range (float): Local radio/V2X broadcast range in km.
        active_chargers (List[EVAgent]): Currently docked and charging EV agents.
        overload_events (int): Number of ticks where requested power breached P_max.
    """

    def __init__(
        self,
        station_id: str = "CS_01",
        num_bays: int = 4,
        p_max: float = 150.0,
        broadcast_range: float = 5.0,
    ):
        self.station_id = station_id
        self.num_bays = num_bays
        self.p_max = p_max
        self.broadcast_range = broadcast_range
        self.active_chargers: List[EVAgent] = []
        self.overload_events: int = 0
        self.total_power_delivered_kwh: float = 0.0

    @property
    def available_bays(self) -> int:
        """Returns the number of currently unoccupied bays."""
        return max(0, self.num_bays - len(self.active_chargers))

    @property
    def current_load_kw(self) -> float:
        """Computes current real-time power draw across all bays in kW."""
        return sum(agent.allocated_power for agent in self.active_chargers)

    @property
    def load_percentage(self) -> float:
        """Returns current grid power utilization as a percentage."""
        if self.p_max <= 0:
            return 100.0
        return (self.current_load_kw / self.p_max) * 100.0

    def broadcast_status(self) -> Dict[str, Any]:
        """
        Broadcasts station status to nearby agents within range.
        Broadcasts: current load %, available bays, P_max, broadcast range.
        """
        return {
            "station_id": self.station_id,
            "num_bays": self.num_bays,
            "available_bays": self.available_bays,
            "p_max": self.p_max,
            "current_load_kw": self.current_load_kw,
            "load_percentage": self.load_percentage,
            "broadcast_range": self.broadcast_range,
        }

    def allocate_power(self) -> Dict[str, float]:
        """
        Step 4 — Grid-aware power splitting (once charging starts):
            total_requested_power = sum(power_request for all charging agents)
            If total_requested_power > P_max:
                For each charging agent:
                    allocated_power = P_max * (agent.urgency_score / sum(all urgency_scores))
            Else:
                allocated_power = agent.power_request  # no constraint, full speed
        """
        if not self.active_chargers:
            return {}

        total_requested = sum(agent.power_request for agent in self.active_chargers)
        allocations: Dict[str, float] = {}

        if total_requested > self.p_max:
            self.overload_events += 1
            total_urgency = sum(agent.compute_urgency_score() for agent in self.active_chargers)

            # Avoid division by zero if all urgency scores are zero
            if total_urgency <= 0:
                equal_split = self.p_max / len(self.active_chargers)
                for agent in self.active_chargers:
                    agent.allocated_power = equal_split
                    allocations[agent.agent_id] = equal_split
            else:
                for agent in self.active_chargers:
                    share = agent.compute_urgency_score() / total_urgency
                    power = self.p_max * share
                    agent.allocated_power = power
                    allocations[agent.agent_id] = power
        else:
            for agent in self.active_chargers:
                agent.allocated_power = agent.power_request
                allocations[agent.agent_id] = agent.power_request

        return allocations

    def dock_agent(self, agent: EVAgent) -> bool:
        """Attempts to dock an agent into an available charging bay."""
        if len(self.active_chargers) < self.num_bays and agent not in self.active_chargers:
            self.active_chargers.append(agent)
            agent.status = "charging"
            return True
        return False

    def release_agent(self, agent: EVAgent) -> None:
        """Releases an agent upon session completion."""
        if agent in self.active_chargers:
            self.active_chargers.remove(agent)
            agent.allocated_power = 0.0

    def tick(self, time_step_hours: float = 1.0 / 60.0) -> None:
        """Advances station state and updates power allocations for active sessions."""
        # Clean up agents that completed charging
        completed = [ag for ag in self.active_chargers if ag.status == "completed" or ag.battery_level >= 0.8]
        for ag in completed:
            ag.update_reputation("completed")
            self.release_agent(ag)

        # Allocate power according to grid constraints
        self.allocate_power()

        # Update energy counter
        self.total_power_delivered_kwh += self.current_load_kw * time_step_hours
