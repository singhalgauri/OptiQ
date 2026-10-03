"""
EVAgent module for Decentralized EV Fast-Charger Coordination (OptiQ).

Each EV is an independent agent that senses its own state (battery %, distance, reputation)
and communicates only with nearby agents/stations. There is no global controller
computing a ranking or issuing commands.
"""

from typing import Dict, List, Optional, Any


class EVAgent:
    """
    Autonomous EV agent participating in peer-to-peer charging coordination.

    Attributes:
        agent_id (str): Unique identifier for the EV agent.
        battery_level (float): State of Charge (SoC), normalized between 0.0 and 1.0.
        distance_to_station (float): Distance in km to the target charging station.
        speed (float): Average speed in km/h for arrival estimation.
        reputation (float): Trust score (0.0 to 1.0 or unbounded with scaling).
        power_request (float): Desired charging power in kW (e.g. 50kW - 150kW).
        w1 (float): Urgency weight for battery deficit (default: 0.5).
        w2 (float): Urgency weight for distance proximity (default: 0.3).
        w3 (float): Urgency weight for reputation (default: 0.2).
        status (str): Current agent status ('en_route', 'waiting', 'charging', 'completed', 'no_show').
        assigned_bay (Optional[int]): Bay index if self-assigned, else None.
        allocated_power (float): Actual charging power allocated in kW.
        wait_time_ticks (int): Ticks spent waiting for a slot.
    """

    def __init__(
        self,
        agent_id: str,
        battery_level: float,
        distance_to_station: float,
        speed: float = 60.0,
        reputation: float = 1.0,
        power_request: float = 50.0,
        w1: float = 0.5,
        w2: float = 0.3,
        w3: float = 0.2,
    ):
        self.agent_id = agent_id
        self.battery_level = max(0.0, min(1.0, battery_level))
        self.distance_to_station = max(0.01, distance_to_station)  # Avoid division by zero
        self.speed = speed
        self.reputation = reputation
        self.power_request = power_request

        # Tunable urgency weights
        self.w1 = w1
        self.w2 = w2
        self.w3 = w3

        # State tracking
        self.status = "en_route"
        self.assigned_bay: Optional[int] = None
        self.allocated_power: float = 0.0
        self.wait_time_ticks: int = 0
        self.charging_ticks: int = 0

    def compute_urgency_score(self) -> float:
        """
        Step 1 — Each agent computes its own urgency score every tick:
            urgency_score = (w1 * (1 - battery_level))
                          + (w2 * (1 / distance_to_station))
                          + (w3 * reputation_score)
        """
        battery_urgency = self.w1 * (1.0 - self.battery_level)
        distance_urgency = self.w2 * (1.0 / max(0.1, self.distance_to_station))
        reputation_component = self.w3 * self.reputation

        return battery_urgency + distance_urgency + reputation_component

    def get_arrival_estimate(self) -> float:
        """
        Calculates estimated time of arrival (ETA) in hours / minutes.
        """
        return self.distance_to_station / max(1.0, self.speed)

    def broadcast_state(self) -> Dict[str, Any]:
        """
        Step 2 — Agents broadcast their urgency score + arrival estimate to all agents within range.
        """
        return {
            "agent_id": self.agent_id,
            "urgency_score": self.compute_urgency_score(),
            "eta": self.get_arrival_estimate(),
            "battery_level": self.battery_level,
            "distance": self.distance_to_station,
            "power_request": self.power_request,
            "status": self.status,
        }

    def evaluate_slot_assignment(
        self,
        peer_broadcasts: List[Dict[str, Any]],
        available_bays: int,
    ) -> bool:
        """
        Step 3 — Decentralized slot assignment (no central arbiter):
            For each agent:
                1. Collect all broadcasted urgency scores within range
                2. Rank self among them
                3. If self is in top N (N = available bays): self-assign a slot
                4. Else: wait, or query a nearby alternate station

        Returns:
            bool: True if slot self-assigned, False otherwise.
        """
        my_urgency = self.compute_urgency_score()
        all_broadcasts = list(peer_broadcasts)
        # Ensure self is included in peer ranking
        if not any(b["agent_id"] == self.agent_id for b in all_broadcasts):
            all_broadcasts.append(self.broadcast_state())

        # Sort agents by urgency score descending
        sorted_peers = sorted(
            all_broadcasts,
            key=lambda x: x["urgency_score"],
            reverse=True,
        )

        # Determine rank (0-indexed)
        rank = next(
            (i for i, b in enumerate(sorted_peers) if b["agent_id"] == self.agent_id),
            len(sorted_peers),
        )

        if rank < available_bays:
            self.status = "charging" if self.distance_to_station <= 0.1 else "reserved"
            return True
        else:
            if self.status != "charging":
                self.status = "waiting"
            return False

    def update_reputation(self, action: str, penalty: float = 0.3, reward: float = 0.05, max_rep: float = 2.0) -> None:
        """
        Step 5 — Reputation update (runs on session end or no-show):
            If agent reserved a slot but didn't arrive:
                agent.reputation -= penalty
            If agent completed session as negotiated:
                agent.reputation += small_reward (capped)
        """
        if action == "no_show":
            self.reputation = max(0.0, self.reputation - penalty)
        elif action == "completed":
            self.reputation = min(max_rep, self.reputation + reward)

    def tick(self, time_step_hours: float = 1.0 / 60.0) -> None:
        """
        Advances the agent state by one simulation tick.
        """
        if self.status == "en_route":
            self.distance_to_station = max(0.0, self.distance_to_station - (self.speed * time_step_hours))
            if self.distance_to_station <= 0.05:
                self.status = "waiting"
        elif self.status == "waiting":
            self.wait_time_ticks += 1
        elif self.status == "charging":
            self.charging_ticks += 1
            # Simple battery gain: kWh = kW * hours; battery % increased
            battery_capacity_kwh = 60.0  # standard EV pack
            energy_delivered_kwh = self.allocated_power * time_step_hours
            self.battery_level = min(1.0, self.battery_level + (energy_delivered_kwh / battery_capacity_kwh))
            if self.battery_level >= 0.8:  # Fast charging target (80% standard)
                self.status = "completed"
