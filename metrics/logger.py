"""
Metrics logger module for Decentralized EV Fast-Charger Coordination (OptiQ).

Records and computes key benchmark metrics:
1. Average wait time for critical (<15% battery) agents
2. Grid overload occurrences (transformer thermal breaches)
3. Fairness score (correlation between initial urgency and service priority)
"""

from typing import List, Dict, Any, Optional
import math


class MetricsLogger:
    """
    Collects tick-level simulation telemetry and generates evaluation reports.
    """

    def __init__(self, system_name: str = "Decentralized"):
        self.system_name = system_name
        self.tick_history: List[Dict[str, Any]] = []
        self.agent_records: Dict[str, Dict[str, Any]] = {}
        self.service_counter = 0

    def register_agent_arrival(self, agent_id: str, battery: float, urgency: float, arrival_tick: int) -> None:
        """Records initial state when an agent arrives in the system."""
        self.agent_records[agent_id] = {
            "agent_id": agent_id,
            "initial_battery": battery,
            "is_critical": battery < 0.15,
            "initial_urgency": urgency,
            "arrival_tick": arrival_tick,
            "service_tick": None,
            "service_order": None,
            "wait_time": 0,
            "energy_charged": 0.0,
            "completed": False,
        }

    def log_tick(
        self,
        tick: int,
        station: Any,
        active_agents: List[Any],
        completed_agents: List[Any],
        requested_power_override: Optional[float] = None,
    ) -> None:
        """Records telemetry for the current simulation tick."""
        total_requested = requested_power_override if requested_power_override is not None else sum(
            ag.power_request for ag in getattr(station, "active_chargers", [])
        )
        total_allocated = sum(ag.allocated_power for ag in getattr(station, "active_chargers", []))
        p_max = getattr(station, "p_max", 150.0)
        is_overloaded = total_requested > p_max or total_allocated > p_max

        # Update service records for newly docked agents
        for ag in getattr(station, "active_chargers", []):
            rec = self.agent_records.get(ag.agent_id)
            if rec and rec["service_order"] is None:
                self.service_counter += 1
                rec["service_order"] = self.service_counter
                rec["service_tick"] = tick
                rec["wait_time"] = tick - rec["arrival_tick"]

        # Update wait times for waiting agents
        for ag in active_agents:
            if ag.agent_id not in self.agent_records:
                self.register_agent_arrival(
                    ag.agent_id,
                    ag.battery_level,
                    ag.compute_urgency_score() if hasattr(ag, "compute_urgency_score") else 1.0 - ag.battery_level,
                    tick,
                )
            if ag.status == "waiting":
                self.agent_records[ag.agent_id]["wait_time"] += 1

        self.tick_history.append({
            "tick": tick,
            "total_requested_kw": total_requested,
            "total_allocated_kw": total_allocated,
            "grid_cap_kw": p_max,
            "is_overloaded": is_overloaded,
            "active_chargers_count": len(getattr(station, "active_chargers", [])),
            "waiting_count": sum(1 for ag in active_agents if ag.status == "waiting"),
        })

    def compute_fairness_score(self) -> float:
        """
        Calculates Pearson correlation between initial urgency and negative wait time
        (higher urgency should lead to shorter wait times / earlier service order).
        Returns a score between -1.0 and +1.0.
        """
        served = [r for r in self.agent_records.values() if r["service_order"] is not None]
        if len(served) < 2:
            return 0.0

        urgencies = [r["initial_urgency"] for r in served]
        # Invert wait time or service order so higher urgency = positive correlation
        service_priorities = [-r["wait_time"] for r in served]

        mean_u = sum(urgencies) / len(urgencies)
        mean_p = sum(service_priorities) / len(service_priorities)

        numerator = sum((u - mean_u) * (p - mean_p) for u, p in zip(urgencies, service_priorities))
        denom_u = math.sqrt(sum((u - mean_u) ** 2 for u in urgencies))
        denom_p = math.sqrt(sum((p - mean_p) ** 2 for p in service_priorities))

        if denom_u == 0 or denom_p == 0:
            return 0.0

        return round(numerator / (denom_u * denom_p), 3)

    def summary(self) -> Dict[str, Any]:
        """Generates summary report for the run."""
        records = list(self.agent_records.values())
        critical = [r for r in records if r["is_critical"]]
        non_critical = [r for r in records if not r["is_critical"]]

        avg_wait_all = sum(r["wait_time"] for r in records) / max(1, len(records))
        avg_wait_critical = sum(r["wait_time"] for r in critical) / max(1, len(critical))
        avg_wait_non_critical = sum(r["wait_time"] for r in non_critical) / max(1, len(non_critical))

        overload_events = sum(1 for t in self.tick_history if t["is_overloaded"])

        return {
            "system_name": self.system_name,
            "total_agents": len(records),
            "critical_agents": len(critical),
            "avg_wait_time_total_minutes": round(avg_wait_all, 2),
            "avg_wait_time_critical_minutes": round(avg_wait_critical, 2),
            "avg_wait_time_regular_minutes": round(avg_wait_non_critical, 2),
            "grid_overload_ticks": overload_events,
            "fairness_score": self.compute_fairness_score(),
        }
