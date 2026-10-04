"""
StationNetwork module for Decentralized EV Fast-Charger Coordination (OptiQ).

Manages a network of ChargingStations laid out along a 1-D road.

Responsibilities
----------------
1. **Station registry**: Add / remove stations; give every station a back-reference to
   the network so they can call reserve_at_next_station().
2. **Broadcast relay**: Collect status from all stations and deliver each station's
   broadcast to agents within its broadcast_range.  Also relay agent-to-agent peer
   broadcasts across the whole network so agents can hear peers at other stations.
3. **Decentralized negotiation per station**: Run one negotiation_round() per station
   each tick so agents self-assign slots without a global dispatcher.
4. **Preemption orchestration**: When a station evicts a low-priority charger it calls
   reserve_at_next_station() here.  The network finds the nearest station (excluding
   the one that evicted) that has a free slot and sends it an inter-station
   'reserve_incoming' message.  The evicted agent's station_id is updated so it
   drives toward the new station.
5. **Divert routing**: If an agent exhausts its patience waiting at one station, the
   simulator calls find_alternate_stations() to get a ranked list of alternatives.
   The best available one is reserved immediately.
"""

import math
from typing import List, Dict, Any, Optional, Sequence

from agents.ev_agent import EVAgent, negotiation_round
from station.charging_station import ChargingStation


class StationNetwork:
    """
    A network of ChargingStations that coordinate through message passing.

    Attributes:
        stations (List[ChargingStation]): All registered stations.
        preemption_enabled (bool): Toggle global preemption behaviour.
        event_log (List[dict]): Human-readable log of inter-station events.
    """

    def __init__(self, preemption_enabled: bool = True):
        self.stations: List[ChargingStation] = []
        self.preemption_enabled = preemption_enabled
        self.event_log: List[Dict[str, Any]] = []

    # ── Station registry ──────────────────────────────────────────────────────

    def add_station(self, station: ChargingStation) -> None:
        """Register a station and give it a back-reference to this network."""
        station.network = self
        self.stations.append(station)

    def get_station(self, station_id: Any) -> Optional[ChargingStation]:
        """Look up a station by its id.  Returns None if not found."""
        for st in self.stations:
            if st.station_id == station_id:
                return st
        return None

    # ── Spatial helpers ───────────────────────────────────────────────────────

    def _distance_between(self, station_a: ChargingStation,
                          station_b: ChargingStation) -> float:
        """Euclidean distance (1-D road model) between two stations in km."""
        return abs(station_a.location_km - station_b.location_km)

    def distance_to_station(self, agent: EVAgent,
                            station: ChargingStation) -> float:
        """
        Distance from an agent to a given station.
        If the agent currently belongs to a station, compute relative to that
        station's location; otherwise use agent.distance_to_station directly.
        """
        home = self.get_station(agent.station_id)
        if home is None:
            return agent.distance_to_station
        return abs(home.location_km - station.location_km) + agent.distance_to_station

    # ── Network-wide broadcasts ───────────────────────────────────────────────

    def collect_station_statuses(self) -> List[Dict[str, Any]]:
        """Return broadcast_status() from every station."""
        return [st.broadcast_status() for st in self.stations]

    def stations_visible_to_agent(self, agent: EVAgent) -> List[Dict[str, Any]]:
        """
        Filter station statuses to those whose broadcast_range reaches the agent.
        Uses the agent's current distance_to_station relative to its home station.
        """
        result = []
        for st in self.stations:
            d = self.distance_to_station(agent, st)
            if d <= st.broadcast_range:
                info = st.broadcast_status()
                info["distance_km"] = d
                result.append(info)
        return result

    def collect_all_peer_broadcasts(
        self, agents: Sequence[EVAgent]
    ) -> List[Dict[str, Any]]:
        """Snapshot of every agent's broadcast_state() — used as peer input."""
        return [ag.broadcast_state() for ag in agents]

    # ── Decentralized negotiation (per station) ───────────────────────────────

    def run_negotiation_round(
        self, agents: Sequence[EVAgent], tick: int = 0
    ) -> Dict[str, List[str]]:
        """
        Run one decentralized negotiation round for every station.

        For each station:
          1. Gather agents whose station_id matches.
          2. Compute free bays.
          3. Call negotiation_round() — agents self-assign by priority.
          4. Optionally attempt preemption for the highest-urgency waiting agent.

        Returns: {station_id: [list of newly-assigned agent_ids]}
        """
        newly_assigned: Dict[str, List[str]] = {}

        for station in self.stations:
            local_agents = [ag for ag in agents if ag.station_id == station.station_id]
            free_bays = station.available_bays

            # Run peer-to-peer slot negotiation
            assigned_agents = negotiation_round(local_agents, station.station_id, free_bays)
            newly_assigned[station.station_id] = [ag.agent_id for ag in assigned_agents]

            # ── Optional preemption pass ────────────────────────────────────
            if self.preemption_enabled and station.free_physical_bays == 0:
                # Find the highest-urgency waiting agent for this station
                waiters = [
                    ag for ag in local_agents if ag.status == "waiting"
                ]
                if waiters:
                    top_waiter = max(waiters, key=lambda ag: ag.compute_urgency_score())
                    victim = station.try_preempt(top_waiter)
                    if victim is not None:
                        self._log_event(tick, "preemption", {
                            "station": station.station_id,
                            "victim": victim.agent_id,
                            "victim_battery": round(victim.battery_level, 3),
                            "incoming": top_waiter.agent_id,
                            "incoming_urgency": round(top_waiter.compute_urgency_score(), 4),
                        })

        return newly_assigned

    # ── Preemption / divert reservation handoff ───────────────────────────────

    def reserve_at_next_station(
        self,
        evicted_agent: EVAgent,
        current_station_id: Any,
    ) -> Optional[str]:
        """
        Find the nearest station (≠ current) with a free slot and reserve it
        for the evicted agent by sending it an inter-station 'reserve_incoming' message.

        Also updates the agent's station_id so it heads toward the new station,
        and sets agent.distance_to_station to the road distance to that station.

        Returns the target station_id if successful, else None.
        """
        current = self.get_station(current_station_id)
        urgency = evicted_agent.compute_urgency_score()

        # Candidate stations: not the current one, must have an available slot
        candidates = [
            st for st in self.stations
            if st.station_id != current_station_id and st.available_bays > 0
        ]
        if not candidates:
            return None

        # Sort by road distance from current station
        if current is not None:
            candidates.sort(key=lambda st: self._distance_between(current, st))
        target = candidates[0]

        # Compute road distance the agent needs to travel
        if current is not None:
            road_dist = self._distance_between(current, target)
        else:
            road_dist = evicted_agent.distance_to_station  # fallback

        eta_hours = road_dist / max(1.0, evicted_agent.speed)

        # Send reservation message to target station
        target.receive_message({
            "type": "reserve_incoming",
            "agent_id": evicted_agent.agent_id,
            "urgency": urgency,
            "eta_hours": eta_hours + 3.0 / 60.0,   # + grace period
        })

        # Redirect the agent
        evicted_agent.station_id = target.station_id
        evicted_agent.distance_to_station = road_dist
        evicted_agent.status = "reserved"
        evicted_agent.reservation_hours_left = eta_hours + 3.0 / 60.0

        self._log_event(0, "cross_station_reservation", {
            "agent": evicted_agent.agent_id,
            "from": current_station_id,
            "to": target.station_id,
            "road_dist_km": round(road_dist, 2),
            "eta_min": round(eta_hours * 60, 1),
        })

        return target.station_id

    def find_alternate_stations(
        self,
        agent: EVAgent,
        exclude_station_id: Any = None,
    ) -> List[Dict[str, Any]]:
        """
        Return a list of alternative station dicts (sorted by distance) for an
        agent that is about to divert.  Each dict matches the format expected by
        EVAgent.pick_alternate():
          {station_id, available_bays, distance_km}

        Also automatically reserves a slot at the best available station.
        """
        alts = []
        for st in self.stations:
            if st.station_id == exclude_station_id:
                continue
            d = self.distance_to_station(agent, st)
            alts.append({
                "station_id": st.station_id,
                "available_bays": st.available_bays,
                "distance_km": round(d, 3),
            })

        alts.sort(key=lambda a: a["distance_km"])

        # Auto-reserve at the best available option
        for alt in alts:
            if alt["available_bays"] > 0:
                target = self.get_station(alt["station_id"])
                if target is not None:
                    eta_hours = alt["distance_km"] / max(1.0, agent.speed)
                    target.accept_reservation(
                        agent_id=agent.agent_id,
                        urgency=agent.compute_urgency_score(),
                        eta_hours=eta_hours + 3.0 / 60.0,
                    )
                    agent.station_id = alt["station_id"]
                    agent.distance_to_station = alt["distance_km"]
                    agent.status = "reserved"
                    agent.reservation_hours_left = eta_hours + 3.0 / 60.0
                    self._log_event(0, "divert_reservation", {
                        "agent": agent.agent_id,
                        "to": alt["station_id"],
                        "distance_km": alt["distance_km"],
                    })
                break

        return alts

    # ── Network-wide tick ─────────────────────────────────────────────────────

    def tick(self, time_step_hours: float = 1.0 / 60.0) -> None:
        """Advance every station by one simulation tick."""
        for station in self.stations:
            station.tick(time_step_hours)

    # ── Logging ───────────────────────────────────────────────────────────────

    def _log_event(self, tick: int, event_type: str, data: Dict[str, Any]) -> None:
        self.event_log.append({"tick": tick, "event": event_type, **data})

    def network_summary(self) -> Dict[str, Any]:
        """Aggregate statistics across all stations."""
        total_power = sum(st.total_power_delivered_kwh for st in self.stations)
        total_overloads = sum(st.overload_events for st in self.stations)
        preemptions = sum(
            1 for e in self.event_log if e.get("event") == "preemption"
        )
        diversions = sum(
            1 for e in self.event_log if e.get("event") in ("divert_reservation",
                                                              "cross_station_reservation")
        )
        return {
            "num_stations": len(self.stations),
            "total_power_delivered_kwh": round(total_power, 2),
            "total_overload_events": total_overloads,
            "total_preemptions": preemptions,
            "total_diversions": diversions,
            "stations": [st.broadcast_status() for st in self.stations],
        }
