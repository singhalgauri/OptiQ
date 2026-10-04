"""
OptiQ Simulation API Server
============================
Runs the Python multi-agent simulation and exposes tick-by-tick events as
JSON over a simple HTTP server.

Endpoints:
  GET  /scenario?agents=N&stations=M&duration=D&seed=S
       → Generate + start a new simulation scenario; returns the full scenario config.
  GET  /tick
       → Advance one simulation tick; returns all agent + station state as JSON.
  GET  /reset
       → Reset simulation to the last generated scenario.
  GET  /status
       → Return current simulation status without advancing.

CORS headers are added so the Next.js frontend can call from localhost:3000.

Usage:
    python api/simulation_server.py              # default port 8765
    python api/simulation_server.py --port 8765
"""

import sys
import os
import json
import argparse
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import urlparse, parse_qs

# Ensure project root is on the path
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)

from simulation.scenario_generator import ScenarioGenerator
from simulation.simulator import Simulator
from station.charging_station import ChargingStation
from station.station_network import StationNetwork

# ── Global simulation state ────────────────────────────────────────────────────

_sim = None
_scenario_agents = []
_scenario_stations = []
_config = {}
_event_buffer = []   # Accumulated events from the current tick


def build_network(stations_cfg, preemption_enabled=True):
    network = StationNetwork(preemption_enabled=preemption_enabled)
    for cfg in stations_cfg:
        network.add_station(ChargingStation(
            station_id=cfg["station_id"],
            num_bays=cfg["num_bays"],
            p_max=cfg["p_max"],
            broadcast_range=cfg["broadcast_range"],
            location_km=cfg["location_km"],
        ))
    return network


def init_simulation(num_agents=40, num_stations=2, duration=120, seed=42):
    global _sim, _scenario_agents, _scenario_stations, _config, _event_buffer
    gen = ScenarioGenerator(seed=seed)
    agents_data, stations_cfg = gen.generate_multi_station_scenario(
        num_agents=num_agents,
        num_stations=num_stations,
        sim_duration_minutes=duration,
        critical_battery_ratio=0.25,
        station_spacing_km=10.0,
        selfish_ratio=0.05,
        no_show_ratio=0.05,
    )
    _scenario_agents = agents_data
    _scenario_stations = stations_cfg
    _config = {
        "num_agents": num_agents,
        "num_stations": num_stations,
        "duration": duration,
        "seed": seed,
    }
    _event_buffer = []

    network = build_network(stations_cfg)
    _sim = Simulator(network=network)
    _sim.load_scenario(agents_data)

    return {
        "status": "initialized",
        "config": _config,
        "agents": agents_data,
        "stations": stations_cfg,
    }


def agent_state(agent):
    return {
        "agent_id": agent.agent_id,
        "status": agent.status,
        "battery_level": round(agent.battery_level, 3),
        "claimed_battery": round(agent.claimed_battery, 3),
        "distance_to_station": round(agent.distance_to_station, 3),
        "urgency_score": round(agent.compute_urgency_score(), 4),
        "reputation": round(agent.reputation, 3),
        "power_request": agent.power_request,
        "allocated_power": round(agent.allocated_power, 2),
        "station_id": agent.station_id,
        "assigned_bay": agent.assigned_bay,
        "wait_time_ticks": agent.wait_time_ticks,
        "charging_ticks": agent.charging_ticks,
        "energy_received_kwh": round(agent.energy_received_kwh, 3),
        "selfish": agent.selfish,
        "will_no_show": agent.will_no_show,
        "caught_lying": agent.caught_lying,
        "seek_ticks": agent.seek_ticks,
    }


def station_state(station):
    chargers = [agent_state(ag) for ag in station.active_chargers]
    waiting_queue = []
    if _sim is not None:
        waiting_queue = [
            agent_state(ag) for ag in _sim.active_agents
            if ag.station_id == station.station_id and ag.status == "waiting"
        ]
        waiting_queue.sort(key=lambda a: -a["urgency_score"])

    return {
        "station_id": station.station_id,
        "num_bays": station.num_bays,
        "available_bays": station.available_bays,
        "free_physical_bays": station.free_physical_bays,
        "p_max": station.p_max,
        "current_load_kw": round(station.current_load_kw, 2),
        "load_percentage": round(station.load_percentage, 1),
        "location_km": station.location_km,
        "active_chargers": chargers,
        "reserved_slots": list(station.reserved_slots.keys()),
        "waiting_queue": waiting_queue,
        "overload_events": station.overload_events,
        "total_power_delivered_kwh": round(station.total_power_delivered_kwh, 2),
    }



def step_simulation():
    global _sim, _event_buffer
    if _sim is None:
        return {"error": "No simulation initialized. Call /scenario first."}

    prev_event_count = len(_sim.network.event_log)
    tick = _sim.current_tick
    _sim.step()
    new_events = _sim.network.event_log[prev_event_count:]

    # Build negotiation events from agent state transitions
    negotiation_logs = []
    for ag in _sim.active_agents:
        if ag.status == "reserved":
            negotiation_logs.append({
                "type": "negotiation",
                "tick": tick,
                "agent_id": ag.agent_id,
                "event": f"{ag.agent_id} won slot negotiation - reserved at {ag.station_id}",
                "urgency": round(ag.compute_urgency_score(), 4),
                "station_id": ag.station_id,
            })
        elif ag.status == "charging":
            negotiation_logs.append({
                "type": "charging",
                "tick": tick,
                "agent_id": ag.agent_id,
                "event": f"{ag.agent_id} charging at {ag.station_id} @ {ag.allocated_power:.0f} kW | bat={ag.battery_level:.1%}",
                "station_id": ag.station_id,
                "power": ag.allocated_power,
            })
        elif ag.status == "waiting":
            negotiation_logs.append({
                "type": "waiting",
                "tick": tick,
                "agent_id": ag.agent_id,
                "event": f"{ag.agent_id} queued at {ag.station_id} [urgency={ag.compute_urgency_score():.3f} rep={ag.reputation:.2f} wait={ag.seek_ticks}t]",
                "station_id": ag.station_id,
                "seek_ticks": ag.seek_ticks,
            })
        elif ag.status == "en_route":
            negotiation_logs.append({
                "type": "en_route",
                "tick": tick,
                "agent_id": ag.agent_id,
                "event": f"{ag.agent_id} en route to {ag.station_id} [{ag.distance_to_station:.1f} km | bat={ag.battery_level:.1%}]",
                "station_id": ag.station_id,
            })

    # Recently completed agents
    for ag in _sim.completed_agents[-10:]:
        if ag.status == "completed":
            negotiation_logs.append({
                "type": "completed",
                "tick": tick,
                "agent_id": ag.agent_id,
                "event": f"{ag.agent_id} DONE - charged {ag.energy_received_kwh:.1f} kWh at {ag.station_id} | rep+",
                "station_id": ag.station_id,
            })
        elif ag.status == "no_show":
            negotiation_logs.append({
                "type": "no_show",
                "tick": tick,
                "agent_id": ag.agent_id,
                "event": f"{ag.agent_id} NO-SHOW at {ag.station_id} | rep- penalty applied",
                "station_id": ag.station_id,
            })
        elif ag.status == "diverted":
            negotiation_logs.append({
                "type": "diverted",
                "tick": tick,
                "agent_id": ag.agent_id,
                "event": f"{ag.agent_id} DIVERTED from queue at {ag.station_id}",
                "station_id": ag.station_id,
            })

    # Network events (preemptions, diversions)
    network_event_logs = []
    for ev in new_events:
        if ev.get("event") == "preemption":
            network_event_logs.append({
                "type": "preemption",
                "tick": tick,
                "event": f"PREEMPT: {ev.get('incoming')} evicts {ev.get('victim')} at {ev.get('station')} (urgency {ev.get('incoming_urgency', 0):.3f})",
                "station_id": ev.get("station"),
                "incoming": ev.get("incoming"),
                "victim": ev.get("victim"),
            })
        elif ev.get("event") in ("cross_station_reservation", "divert_reservation"):
            dist = ev.get("distance_km", ev.get("road_dist_km", 0))
            network_event_logs.append({
                "type": "diversion",
                "tick": tick,
                "event": f"DIVERT: {ev.get('agent')} -> {ev.get('to')} ({dist:.1f} km away)",
                "agent": ev.get("agent"),
                "to": ev.get("to"),
            })

    return {
        "tick": tick,
        "active_agents": [agent_state(ag) for ag in _sim.active_agents],
        "completed_agents": [agent_state(ag) for ag in _sim.completed_agents[-30:]],
        "stations": [station_state(st) for st in _sim.network.stations],
        "negotiation_logs": negotiation_logs,
        "network_events": network_event_logs,
        "is_done": _sim.current_tick >= _config.get("duration", 120),
        "network_summary": _sim.network_summary,
    }


def get_status():
    if _sim is None:
        return {"status": "idle", "tick": 0}
    return {
        "status": "running" if _sim.current_tick < _config.get("duration", 120) else "done",
        "tick": _sim.current_tick,
        "config": _config,
        "active_agents_count": len(_sim.active_agents),
        "completed_agents_count": len(_sim.completed_agents),
        "stations": [station_state(st) for st in _sim.network.stations],
    }


# ── HTTP Handler ───────────────────────────────────────────────────────────────

class SimHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass  # suppress default logs

    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        params = parse_qs(parsed.query)

        def p(key, default, cast=int):
            vals = params.get(key, [str(default)])
            try:
                return cast(vals[0])
            except Exception:
                return default

        try:
            if parsed.path == "/scenario":
                data = init_simulation(
                    num_agents=p("agents", 40),
                    num_stations=p("stations", 2),
                    duration=p("duration", 120),
                    seed=p("seed", 42),
                )
            elif parsed.path == "/tick":
                data = step_simulation()
            elif parsed.path == "/reset":
                if _config:
                    data = init_simulation(**_config)
                else:
                    data = {"error": "No scenario initialized."}
            elif parsed.path == "/status":
                data = get_status()
            elif parsed.path == "/health":
                data = {"status": "ok"}
            else:
                self.send_response(404)
                self._cors()
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps({"error": "Not found"}).encode())
                return
        except Exception as e:
            data = {"error": str(e)}

        body = json.dumps(data, default=str).encode()
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    parser = argparse.ArgumentParser(description="OptiQ Simulation API Server")
    parser.add_argument("--port", type=int, default=8765, help="HTTP port (default: 8765)")
    args = parser.parse_args()

    # Pre-init with defaults
    init_simulation()

    server = HTTPServer(("0.0.0.0", args.port), SimHandler)
    print(f"[OptiQ API] Server running on http://localhost:{args.port}")
    print(f"[OptiQ API] Endpoints: /scenario  /tick  /status  /reset  /health")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[OptiQ API] Shutting down.")


if __name__ == "__main__":
    main()
