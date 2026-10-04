"""
ChargingStation module for Decentralized EV Fast-Charger Coordination (OptiQ).

The Charging Station serves as a shared physical resource.
Key design rule: The station does NOT compute a global ranking or dictate slots.
Instead, it:
1. Broadcasts its physical state (available bays, current load %, local range)
2. Enforces local grid thermal constraints via Step 4 proportional power splitting.
3. Supports preemption: evicts the lowest-priority charger when a critically urgent
   incoming agent arrives and no bays are free, then notifies the StationNetwork to
   find and reserve a spot at the next best station for the evicted agent.
4. Accepts cross-station reservation requests from sibling stations for diverted EVs.
"""

import math
from typing import List, Dict, Any, Optional, TYPE_CHECKING

from agents.ev_agent import EVAgent

if TYPE_CHECKING:
    from station.station_network import StationNetwork

# ── Preemption thresholds ────────────────────────────────────────────────────
PREEMPT_URGENCY_MARGIN = 0.15   # incoming urgency must exceed incumbent by this much
PREEMPT_BATTERY_CEILING = 0.12  # incumbent battery must be above this to be evictable


class ChargingStation:
    """
    Represents a shared EV Fast Charging Station under local grid power constraints.

    Attributes:
        station_id (str): Unique identifier for the station.
        num_bays (int): Total number of physical charging bays.
        p_max (float): Total grid power cap in kW (transformer thermal constraint).
        broadcast_range (float): Local radio/V2X broadcast range in km.
        location_km (float): 1-D position on the road network (used by StationNetwork).
        active_chargers (List[EVAgent]): Currently docked and charging EV agents.
        reserved_slots (Dict[str, dict]): agent_id → reservation info for incoming EVs.
        overload_events (int): Number of ticks where requested power breached P_max.
        network (Optional[StationNetwork]): Back-reference set by StationNetwork.add_station().
    """

    def __init__(
        self,
        station_id: str = "CS_01",
        num_bays: int = 4,
        p_max: float = 150.0,
        broadcast_range: float = 5.0,
        location_km: float = 0.0,
    ):
        self.station_id = station_id
        self.num_bays = num_bays
        self.p_max = p_max
        self.broadcast_range = broadcast_range
        self.location_km = location_km

        self.active_chargers: List[EVAgent] = []
        self.reserved_slots: Dict[str, Dict[str, Any]] = {}   # agent_id → {urgency, eta_hours}
        self.overload_events: int = 0
        self.total_power_delivered_kwh: float = 0.0

        # Set by StationNetwork after adding this station
        self.network: Optional["StationNetwork"] = None

        # Inter-station message inbox
        self._inbox: List[Dict[str, Any]] = []

    # ── Capacity helpers ─────────────────────────────────────────────────────

    @property
    def available_bays(self) -> int:
        """Physical bays not occupied by active chargers OR confirmed reservations."""
        occupied = len(self.active_chargers) + len(self.reserved_slots)
        return max(0, self.num_bays - occupied)

    @property
    def free_physical_bays(self) -> int:
        """Bays not occupied by active chargers (ignoring reservations)."""
        return max(0, self.num_bays - len(self.active_chargers))

    @property
    def current_load_kw(self) -> float:
        """Current real-time power draw across all bays in kW."""
        return sum(agent.allocated_power for agent in self.active_chargers)

    @property
    def load_percentage(self) -> float:
        """Grid power utilisation as a percentage."""
        if self.p_max <= 0:
            return 100.0
        return (self.current_load_kw / self.p_max) * 100.0

    # ── Broadcast ────────────────────────────────────────────────────────────

    def broadcast_status(self) -> Dict[str, Any]:
        """
        Broadcasts station status to nearby agents within range.
        Includes location_km so agents can compute distance to this station.
        """
        return {
            "station_id": self.station_id,
            "num_bays": self.num_bays,
            "available_bays": self.available_bays,
            "free_physical_bays": self.free_physical_bays,
            "p_max": self.p_max,
            "current_load_kw": self.current_load_kw,
            "load_percentage": self.load_percentage,
            "broadcast_range": self.broadcast_range,
            "location_km": self.location_km,
        }

    # ── Power allocation (Step 4) ─────────────────────────────────────────────

    def allocate_power(self) -> Dict[str, float]:
        """
        Grid-aware urgency-proportional power splitting.
        Returns {agent_id: allocated_kw}.
        """
        if not self.active_chargers:
            return {}

        total_requested = sum(ag.power_request for ag in self.active_chargers)
        allocations: Dict[str, float] = {}

        if total_requested > self.p_max:
            self.overload_events += 1
            total_urgency = sum(ag.compute_urgency_score() for ag in self.active_chargers)

            if total_urgency <= 0:
                equal_split = self.p_max / len(self.active_chargers)
                for ag in self.active_chargers:
                    ag.allocated_power = equal_split
                    allocations[ag.agent_id] = equal_split
            else:
                for ag in self.active_chargers:
                    share = ag.compute_urgency_score() / total_urgency
                    power = self.p_max * share
                    ag.allocated_power = power
                    allocations[ag.agent_id] = power
        else:
            for ag in self.active_chargers:
                ag.allocated_power = ag.power_request
                allocations[ag.agent_id] = ag.power_request

        return allocations

    # ── Docking / release ────────────────────────────────────────────────────

    def dock_agent(self, agent: EVAgent) -> bool:
        """
        Dock an agent into an available bay.
        Consumes an existing reservation for this agent if present.
        Returns True on success.
        """
        self.reserved_slots.pop(agent.agent_id, None)
        if len(self.active_chargers) < self.num_bays and agent not in self.active_chargers:
            self.active_chargers.append(agent)
            agent.status = "charging"
            agent.station_id = self.station_id
            return True
        return False

    def release_agent(self, agent: EVAgent) -> None:
        """Release an agent when its session completes."""
        if agent in self.active_chargers:
            self.active_chargers.remove(agent)
            agent.allocated_power = 0.0

    # ── Reservation management (cross-station) ────────────────────────────────

    def accept_reservation(self, agent_id: str, urgency: float, eta_hours: float) -> bool:
        """
        Reserve a future bay for an incoming diverted / preempted agent.
        Called by StationNetwork when routing an evicted EV to this station.
        Returns True if a slot was available and the reservation was recorded.
        """
        if self.available_bays > 0:
            self.reserved_slots[agent_id] = {
                "urgency": urgency,
                "eta_hours": eta_hours,
            }
            return True
        return False

    def cancel_reservation(self, agent_id: str) -> None:
        """Cancel a reservation (e.g. agent successfully docked elsewhere)."""
        self.reserved_slots.pop(agent_id, None)

    def expire_reservations(self, time_step_hours: float) -> List[str]:
        """
        Tick down reservation ETAs. Returns list of agent_ids whose reservations expired.
        """
        expired: List[str] = []
        for aid in list(self.reserved_slots):
            self.reserved_slots[aid]["eta_hours"] -= time_step_hours
            if self.reserved_slots[aid]["eta_hours"] <= 0:
                expired.append(aid)
                del self.reserved_slots[aid]
        return expired

    # ── Inter-station inbox ───────────────────────────────────────────────────

    def receive_message(self, msg: Dict[str, Any]) -> None:
        """
        Accept an inter-station message into this station's inbox.
        Supported msg types:
          'reserve_incoming' – another station is sending a diverted EV here.
        """
        self._inbox.append(msg)

    def _process_inbox(self) -> None:
        """Process all queued inter-station messages at tick start."""
        for msg in self._inbox:
            if msg.get("type") == "reserve_incoming":
                self.accept_reservation(
                    agent_id=msg["agent_id"],
                    urgency=msg["urgency"],
                    eta_hours=msg["eta_hours"],
                )
        self._inbox.clear()

    # ── Preemption (Step 3b) ──────────────────────────────────────────────────

    def try_preempt(self, incoming: EVAgent) -> Optional[EVAgent]:
        """
        Check whether `incoming` justifies evicting a lower-priority charger.

        Eviction rules:
          1. All physical bays must be full.
          2. Candidate must have battery_level > PREEMPT_BATTERY_CEILING (already
             received substantial charge — safe to move).
          3. Incoming urgency must exceed candidate's urgency by PREEMPT_URGENCY_MARGIN.

        When eviction occurs:
          - Victim's status → 'waiting'; seek_ticks reset for a fair re-queue.
          - StationNetwork is notified to reserve a spot at the next best station.

        Returns the evicted EVAgent, or None if no preemption occurred.
        """
        if self.free_physical_bays > 0:
            return None  # free bay exists — no preemption needed

        incoming_urgency = incoming.compute_urgency_score()

        # Only consider chargers whose battery is safely above critical
        candidates = [
            ag for ag in self.active_chargers
            if ag.battery_level > PREEMPT_BATTERY_CEILING
        ]
        if not candidates:
            return None

        victim = min(candidates, key=lambda ag: ag.compute_urgency_score())
        if incoming_urgency - victim.compute_urgency_score() < PREEMPT_URGENCY_MARGIN:
            return None  # margin insufficient

        # ── Evict the victim ──────────────────────────────────────────────────
        self.release_agent(victim)
        victim.status = "waiting"
        victim.seek_ticks = 0  # give it a fair chance in re-negotiation

        # Ask the network to find and reserve the next best station for the victim
        if self.network is not None:
            self.network.reserve_at_next_station(
                evicted_agent=victim,
                current_station_id=self.station_id,
            )

        return victim

    # ── Main tick ─────────────────────────────────────────────────────────────

    def tick(self, time_step_hours: float = 1.0 / 60.0) -> None:
        """Advances station state and updates power allocations for active sessions."""
        # 0. Process inter-station messages first
        self._process_inbox()

        # 1. Expire stale cross-station reservations
        self.expire_reservations(time_step_hours)

        # 2. Clean up agents that completed charging
        completed = [
            ag for ag in self.active_chargers
            if ag.status == "completed" or ag.battery_level >= ag.target_soc
        ]
        for ag in completed:
            ag.update_reputation("completed")
            self.release_agent(ag)

        # 3. Allocate power according to grid constraints
        self.allocate_power()

        # 4. Update energy counter
        self.total_power_delivered_kwh += self.current_load_kw * time_step_hours
