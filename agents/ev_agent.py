"""
EVAgent module for Decentralized EV Fast-Charger Coordination (OptiQ).

Each EV is an independent agent that senses its own state (battery %, distance, reputation)
and communicates only with nearby agents/stations. There is no global controller
computing a ranking or issuing commands.

Units: distance km, speed km/h, power kW, energy kWh. One tick = time_step_hours
(default 1/60 h = 1 minute).

Status lifecycle:
    en_route -> waiting -> reserved -> charging -> completed
                  |           |
                  |           +--> no_show      (reserved, never arrived)
                  +--> diverted                 (gave up, went elsewhere)
"""

import math
from typing import Any, Dict, List, Optional, Sequence

# ---- Tunable constants -----------------------------------------------------
REP_START = 0.5            # neutral starting reputation
REP_MAX = 1.0              # reputation ceiling
NO_SHOW_PENALTY = 0.30     # reserved a bay, never arrived
LIE_PENALTY = 0.35         # caught misreporting battery at the plug
COMPLETION_REWARD = 0.05   # finished session as negotiated

COMM_RANGE_KM = 5.0        # broadcasts are heard within this distance of the station
ARRIVE_RADIUS_KM = 0.05    # "physically at the station"
GRACE_HOURS = 3.0 / 60.0   # extra time allowed beyond ETA before a no-show
LIE_TOLERANCE = 0.10       # allowed gap between claimed and real battery
SELFISH_CLAIM = 0.02       # battery level a selfish agent pretends to have

TERMINAL = ("completed", "no_show", "diverted")


class EVAgent:
    """
    Autonomous EV agent participating in peer-to-peer charging coordination.

    Attributes (original skeleton):
        agent_id, battery_level, distance_to_station, speed, reputation,
        power_request, w1, w2, w3, status, assigned_bay, allocated_power,
        wait_time_ticks, charging_ticks

    Attributes (added):
        station_id, selfish, will_no_show, comm_range_km, patience_ticks,
        battery_capacity_kwh, target_soc, seek_ticks, reservation_hours_left,
        energy_received_kwh, caught_lying
    """

    def __init__(
        self,
        agent_id: str,
        battery_level: float,
        distance_to_station: float,
        speed: float = 60.0,
        reputation: float = REP_START,
        power_request: float = 50.0,
        w1: float = 0.5,
        w2: float = 0.3,
        w3: float = 0.2,
        *,
        station_id: Any = 0,
        selfish: bool = False,
        will_no_show: bool = False,
        comm_range_km: float = COMM_RANGE_KM,
        patience_ticks: int = 30,
        battery_capacity_kwh: float = 60.0,
        target_soc: float = 0.8,
    ):
        self.agent_id = agent_id
        self.battery_level = max(0.0, min(1.0, battery_level))
        self.distance_to_station = max(0.01, distance_to_station)
        self.speed = speed
        self.reputation = reputation
        self.power_request = power_request

        self.w1 = w1
        self.w2 = w2
        self.w3 = w3

        # --- new behaviour switches / parameters ---
        self.station_id = station_id
        self.selfish = selfish
        self.will_no_show = will_no_show
        self.comm_range_km = comm_range_km
        self.patience_ticks = patience_ticks
        self.battery_capacity_kwh = battery_capacity_kwh
        self.target_soc = target_soc

        # --- state tracking ---
        self.status = "en_route"
        self.assigned_bay: Optional[int] = None   # owned by the station (Person 2)
        self.allocated_power: float = 0.0          # set by the station every tick
        self.wait_time_ticks: int = 0              # ticks waiting AT the station
        self.charging_ticks: int = 0
        self.seek_ticks: int = 0                   # ticks spent contending (patience)
        self.reservation_hours_left: Optional[float] = None
        self.energy_received_kwh: float = 0.0
        self.caught_lying: bool = False

    # ------------------------------------------------------------------
    # Sensing helpers
    # ------------------------------------------------------------------
    def at_station(self) -> bool:
        return self.distance_to_station <= ARRIVE_RADIUS_KM

    @property
    def claimed_battery(self) -> float:
        """What this agent TELLS others. Selfish agents understate it."""
        if self.selfish:
            return min(self.battery_level, SELFISH_CLAIM)
        return self.battery_level

    # ------------------------------------------------------------------
    # Step 1 - urgency
    # ------------------------------------------------------------------
    def compute_urgency_score(self) -> float:
        """
        urgency = w1*(1 - battery) + w2*(1/(1+distance)) + w3*reputation

        Changes vs skeleton:
          * uses claimed_battery (so a selfish agent can lie)
          * proximity uses 1/(1+d) instead of 1/max(0.1, d). The old form reaches
            3.0 at d=0.1 km, which swamps the battery term (max 0.5).
        """
        battery_urgency = self.w1 * (1.0 - self.claimed_battery)
        distance_urgency = self.w2 * (1.0 / (1.0 + self.distance_to_station))
        reputation_component = self.w3 * self.reputation
        return battery_urgency + distance_urgency + reputation_component

    def get_arrival_estimate(self) -> float:
        """ETA in hours."""
        return self.distance_to_station / max(1.0, self.speed)

    # ------------------------------------------------------------------
    # Step 2 - broadcast
    # ------------------------------------------------------------------
    def broadcast_state(self) -> Dict[str, Any]:
        """Same keys as the skeleton, plus station_id. 'battery_level' is the
        CLAIMED level: peers never see the true value."""
        return {
            "agent_id": self.agent_id,
            "station_id": self.station_id,
            "urgency_score": self.compute_urgency_score(),
            "eta": self.get_arrival_estimate(),
            "battery_level": self.claimed_battery,
            "distance": self.distance_to_station,
            "power_request": self.power_request,
            "status": self.status,
        }

    # ------------------------------------------------------------------
    # State transition: start contending once the station is in range
    # ------------------------------------------------------------------
    def update_state(self) -> None:
        if (self.status == "en_route"
                and self.distance_to_station <= self.comm_range_km):
            self.status = "waiting"

    # ------------------------------------------------------------------
    # Step 3 - decentralized slot assignment
    # ------------------------------------------------------------------
    def evaluate_slot_assignment(
        self,
        peer_broadcasts: List[Dict[str, Any]],
        available_bays: int,
    ) -> bool:
        """
        Rank myself among the contenders I can hear; take a bay if I'm in the
        top `available_bays`. Returns True if I self-assigned.

        Heard = same station, status 'waiting' (still contending), and within
        comm range of the station. My own entry is always rebuilt fresh.
        """
        self.update_state()
        if self.status != "waiting" or available_bays <= 0:
            return False

        mine = self.broadcast_state()
        contenders = [mine] + [
            b for b in peer_broadcasts
            if b["agent_id"] != self.agent_id
            and b.get("station_id", self.station_id) == self.station_id
            and b.get("status") == "waiting"
            and b["distance"] <= self.comm_range_km
        ]
        # Deterministic tie-break so everyone computes the same ranking.
        contenders.sort(key=lambda b: (-round(b["urgency_score"], 9),
                                       b["eta"], str(b["agent_id"])))
        rank = next(i for i, b in enumerate(contenders)
                    if b["agent_id"] == self.agent_id)

        if rank >= available_bays:
            return False                      # stay 'waiting'

        self.reservation_hours_left = self.get_arrival_estimate() + GRACE_HOURS
        if self.at_station():
            self.start_charging()
        else:
            self.status = "reserved"
        return True

    # ------------------------------------------------------------------
    # Plugging in (where lies get caught)
    # ------------------------------------------------------------------
    def start_charging(self, verify: bool = True) -> None:
        """Plug in. The plug reveals the TRUE battery; a big mismatch with
        the claim costs reputation. FCFS baseline calls with verify=False."""
        if verify and abs(self.claimed_battery - self.battery_level) > LIE_TOLERANCE:
            self.caught_lying = True
            self.update_reputation("lied")
        self.status = "charging"
        self.reservation_hours_left = None

    # ------------------------------------------------------------------
    # Wait vs. divert
    # ------------------------------------------------------------------
    def should_divert(self) -> bool:
        return self.status == "waiting" and self.seek_ticks > self.patience_ticks

    def pick_alternate(self, alternates: List[Dict[str, Any]]) -> Optional[Any]:
        """alternates: [{'station_id', 'available_bays', 'distance_km'}, ...].
        Pick the closest one with a free bay; mark myself diverted."""
        options = [a for a in alternates if a["available_bays"] > 0]
        if not options:
            return None
        best = min(options, key=lambda a: a["distance_km"])
        self.status = "diverted"
        return best["station_id"]

    # ------------------------------------------------------------------
    # Step 5 - reputation
    # ------------------------------------------------------------------
    def update_reputation(
        self,
        action: str,
        penalty: float = NO_SHOW_PENALTY,
        reward: float = COMPLETION_REWARD,
        max_rep: float = REP_MAX,
        lie_penalty: float = LIE_PENALTY,
    ) -> None:
        if action == "no_show":
            self.reputation = max(0.0, self.reputation - penalty)
        elif action == "lied":
            self.reputation = max(0.0, self.reputation - lie_penalty)
        elif action == "completed":
            self.reputation = min(max_rep, self.reputation + reward)

    # ------------------------------------------------------------------
    # One simulation tick
    # ------------------------------------------------------------------
    def tick(self, time_step_hours: float = 1.0 / 60.0) -> None:
        if self.status in TERMINAL:
            return

        was_at_station = self.at_station()   # sampled BEFORE moving this tick

        # counters
        if self.status == "waiting":
            self.seek_ticks += 1
        if self.status in ("waiting", "reserved") and was_at_station:
            self.wait_time_ticks += 1

        # movement (a no-show driver stops driving once they hold a reservation)
        moving = self.status in ("en_route", "waiting", "reserved") and not (
            self.status == "reserved" and self.will_no_show)
        if moving and self.distance_to_station > 0.0:
            dist_step = min(self.distance_to_station, self.speed * time_step_hours)
            self.distance_to_station = max(
                0.0, self.distance_to_station - dist_step)
            # Deplete reserves whilst travelling:
            # Typical EV energy consumption ~0.20 kWh per km
            energy_consumed_kwh = dist_step * 0.20
            battery_drop = energy_consumed_kwh / max(10.0, self.battery_capacity_kwh)
            self.battery_level = max(0.02, round(self.battery_level - battery_drop, 4))


        self.update_state()

        # reservation: plug in on arrival, or expire into a no-show
        if self.status == "reserved":
            if self.at_station():
                self.start_charging()
            else:
                self.reservation_hours_left -= time_step_hours
                if self.reservation_hours_left <= 0:
                    self.status = "no_show"
                    self.update_reputation("no_show")

        # charging (power comes from the station via allocated_power)
        if self.status == "charging":
            self.charging_ticks += 1
            energy = self.allocated_power * time_step_hours
            room = (self.target_soc - self.battery_level) * self.battery_capacity_kwh
            energy = max(0.0, min(energy, room))
            self.battery_level += energy / self.battery_capacity_kwh
            self.energy_received_kwh += energy
            if self.battery_level >= self.target_soc - 1e-9:
                self.battery_level = self.target_soc
                self.status = "completed"
                self.allocated_power = 0.0
                self.update_reputation("completed")


# ---------------------------------------------------------------------------
# Helper: one negotiation round (Person 2's loop calls this once per tick)
# ---------------------------------------------------------------------------
def negotiation_round(agents: Sequence[EVAgent], station_id: Any,
                      free_bays: int) -> List[EVAgent]:
    """Phase 1: everyone updates and broadcasts (one snapshot).
    Phase 2: every contender independently evaluates that same snapshot.
    free_bays = n_bays - (agents 'reserved' + 'charging')."""
    local = [a for a in agents if a.station_id == station_id]
    for a in local:
        a.update_state()
    snapshot = [a.broadcast_state() for a in local]
    return [a for a in local
            if a.status == "waiting" and a.evaluate_slot_assignment(snapshot, free_bays)]