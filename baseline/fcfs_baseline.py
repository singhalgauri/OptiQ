"""
FCFS Baseline Simulator module (Run A) for comparison with Decentralized system (Run B).

Simulates standard uncoordinated public EV charging:
- First-Come-First-Served (FCFS) queue order without urgency awareness.
- No grid-aware power throttling: agents charge at unmanaged maximum request,
  leading to local transformer thermal limit breaches (grid overload events).
"""

from typing import List, Dict, Any, Optional
from agents.ev_agent import EVAgent, REP_START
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
        self.num_bays = num_bays
        self.p_max = p_max
        self.station = ChargingStation(num_bays=num_bays, p_max=p_max)
        self.logger = logger or MetricsLogger(system_name="Baseline (FCFS)")
        self.tick_duration_minutes = tick_duration_minutes
        self.current_tick = 0
        self.fifo_queue: List[EVAgent] = []
        self.active_chargers: List[EVAgent] = []
        self.completed_agents: List[EVAgent] = []
        self.all_agents: List[EVAgent] = []
        self.incoming_schedule: List[Dict[str, Any]] = []
        self._arrivals_by_tick: Dict[int, List[Dict[str, Any]]] = {}

        # Grid-stress counters (kept here so results don't depend on the logger)
        self.overload_events = 0        # ticks where total draw > p_max
        self.overload_kw_total = 0.0    # cumulative excess kW above p_max
        self.peak_demand_kw = 0.0

    def load_scenario(self, scenario_data: List[Dict[str, Any]]) -> None:
        """Loads EV arrival schedule (grouped by tick; order within a tick is kept)."""
        self.incoming_schedule = list(scenario_data)
        self._arrivals_by_tick = {}
        for ev in self.incoming_schedule:
            self._arrivals_by_tick.setdefault(ev["arrival_tick"], []).append(ev)

    # ------------------------------------------------------------------
    def _free_bay_index(self) -> int:
        used = {ag.assigned_bay for ag in self.active_chargers}
        return next(i for i in range(self.num_bays) if i not in used)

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
        for data in self._arrivals_by_tick.get(self.current_tick, []):
            agent = EVAgent(
                agent_id=data["agent_id"],
                battery_level=data["battery_level"],
                distance_to_station=0.0,  # Arrived at station physical queue
                speed=data.get("speed", 60.0),
                reputation=data.get("reputation", REP_START),
                power_request=data.get("power_request", 50.0),
                selfish=data.get("selfish", False),
                battery_capacity_kwh=data.get("battery_capacity_kwh", 60.0),
                target_soc=data.get("target_soc", 0.8),
            )
            agent.status = "waiting"
            self.fifo_queue.append(agent)
            self.all_agents.append(agent)
            self.logger.register_agent_arrival(
                agent_id=agent.agent_id,
                battery=agent.battery_level,
                # Fairness is judged on TRUE need (1 - battery), identical in both runs.
                urgency=1.0 - agent.battery_level,
                arrival_tick=self.current_tick,
            )

        # 2. Dock available bays in strict FIFO order
        while len(self.active_chargers) < self.num_bays and self.fifo_queue:
            next_agent = self.fifo_queue.pop(0)
            next_agent.assigned_bay = self._free_bay_index()
            next_agent.start_charging(verify=False)   # FCFS never checks claims
            # In unmanaged baseline, agent receives full requested power regardless of grid cap
            next_agent.allocated_power = next_agent.power_request
            self.active_chargers.append(next_agent)

        # 3. Grid overload accounting, then advance everybody one tick
        total_requested = sum(ag.power_request for ag in self.active_chargers)
        self.peak_demand_kw = max(self.peak_demand_kw, total_requested)
        if total_requested > self.p_max:
            self.overload_events += 1
            self.overload_kw_total += total_requested - self.p_max

        for agent in self.active_chargers:
            agent.tick(time_step_hours)
        for agent in self.fifo_queue:       # queued cars must tick too, or their
            agent.tick(time_step_hours)     # wait_time_ticks would never increase

        # 4. Release finished sessions (the agent marks itself 'completed')
        finished = [ag for ag in self.active_chargers if ag.status == "completed"]
        for ag in finished:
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

    def summary(self) -> Dict[str, Any]:
        """Quick headline numbers (independent of the logger) for sanity checks."""
        waits = [ag.wait_time_ticks for ag in self.all_agents]
        n = len(waits)
        return {
            "agents": n,
            "completed": len(self.completed_agents),
            "still_queued": len(self.fifo_queue),
            "avg_wait_ticks": sum(waits) / n if n else 0.0,
            "max_wait_ticks": max(waits) if waits else 0,
            "overload_events": self.overload_events,
            "overload_kw_total": self.overload_kw_total,
            "peak_demand_kw": self.peak_demand_kw,
        }