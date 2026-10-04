"""
Main entry point for Decentralized EV Fast-Charger Coordination (OptiQ).

Executes the benchmark experiment comparing:
  - Run A (Baseline): First-Come-First-Served, unmanaged grid draw, single station
  - Run B (OptiQ):    Decentralized urgency-based negotiation + grid-aware power
                      splitting across a multi-station network with preemption and
                      cross-station reservation handoff.

Usage examples
--------------
  py -3 main.py                          # default: 3 stations, 40 EVs, 120 min
  py -3 main.py --stations 5 --agents 60 --duration 180
  py -3 main.py --render                 # enable pygame GUI (optional)
  py -3 main.py --no-preempt             # disable preemption for comparison
"""

import argparse
import sys

from simulation.scenario_generator import ScenarioGenerator
from simulation.simulator import Simulator
from baseline.fcfs_baseline import FCFSSimulator
from station.charging_station import ChargingStation
from station.station_network import StationNetwork
from visualization.charts import plot_comparison_charts


def build_network(
    stations_cfg: list,
    preemption_enabled: bool = True,
) -> StationNetwork:
    """Construct a StationNetwork from the scenario generator's station config list."""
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


def run_benchmark(
    num_agents: int = 40,
    num_stations: int = 3,
    sim_duration_minutes: int = 120,
    seed: int = 42,
    preemption_enabled: bool = True,
    render_gui: bool = False,
    chart_output: str = "benchmark_comparison.png",
):
    print("=" * 70)
    print("   OptiQ — Decentralized Multi-Agent EV Fast-Charger Coordination   ")
    print("             KPIT Technologies | K-Impact 2.0 Benchmark             ")
    print("=" * 70)
    print(
        f"[*] Config: {num_agents} EVs | {num_stations} stations | "
        f"{sim_duration_minutes} min | preemption={'ON' if preemption_enabled else 'OFF'} | seed={seed}\n"
    )

    # ── 1. Generate scenario ──────────────────────────────────────────────────
    generator = ScenarioGenerator(seed=seed)

    # Multi-station scenario (for Run B)
    agents_data, stations_cfg = generator.generate_multi_station_scenario(
        num_agents=num_agents,
        num_stations=num_stations,
        sim_duration_minutes=sim_duration_minutes,
        critical_battery_ratio=0.25,
        station_spacing_km=10.0,
        selfish_ratio=0.05,
        no_show_ratio=0.05,
    )

    # Single-station scenario (for Run A — same agents, same seed)
    generator.set_seed(seed)
    baseline_scenario = generator.generate_benchmark_scenario(
        num_agents=num_agents,
        sim_duration_minutes=sim_duration_minutes,
        critical_battery_ratio=0.25,
    )

    # ── 2. Run A: FCFS Baseline ────────────────────────────────────────────────
    print("[*] Executing Run A: First-Come-First-Served (FCFS Baseline)...")
    # Use total bays = num_stations × 4  so it's a fair capacity comparison
    total_bays = sum(cfg["num_bays"] for cfg in stations_cfg)
    total_pmax = sum(cfg["p_max"] for cfg in stations_cfg)
    baseline_sim = FCFSSimulator(num_bays=total_bays, p_max=total_pmax)
    baseline_sim.load_scenario(baseline_scenario)
    baseline_logger = baseline_sim.run(total_ticks=sim_duration_minutes)
    summary_a = baseline_logger.summary()
    print("    -> Run A complete.")

    # ── 3. Run B: Decentralized Multi-Station OptiQ ───────────────────────────
    print("[*] Executing Run B: Decentralized Multi-Station Coordination (OptiQ)...")
    network = build_network(stations_cfg, preemption_enabled=preemption_enabled)
    decentralized_sim = Simulator(network=network)
    decentralized_sim.load_scenario(agents_data)

    renderer = None
    if render_gui:
        try:
            from visualization.pygame_render import PygameRenderer
            renderer = PygameRenderer()
            renderer.init_display()
        except Exception as e:
            print(f"[!] GUI not available: {e}")

    for _ in range(sim_duration_minutes):
        decentralized_sim.step()
        if renderer and renderer.is_initialized:
            if not renderer.render_frame(decentralized_sim):
                print("[!] GUI display closed by user.")
                break

    if renderer:
        renderer.close()

    summary_b = decentralized_sim.logger.summary()
    net_sum = decentralized_sim.network_summary
    print("    -> Run B complete.\n")

    # ── 4. Results Table ──────────────────────────────────────────────────────
    W = 70
    print("=" * W)
    print(f"{'Metric':<42} | {'Run A (FCFS)':<12} | {'Run B (OptiQ)':<12}")
    print("-" * W)

    def row(label, a, b, fmt=".1f"):
        print(f"{label:<42} | {format(a, fmt):<12} | {format(b, fmt):<12}")

    row("Avg Wait Time — All Agents (min)",
        summary_a["avg_wait_time_total_minutes"],
        summary_b["avg_wait_time_total_minutes"])
    row("Avg Wait Time — Critical <15% SoC (min)",
        summary_a["avg_wait_time_critical_minutes"],
        summary_b["avg_wait_time_critical_minutes"])
    row("Avg Wait Time — Regular Agents (min)",
        summary_a["avg_wait_time_regular_minutes"],
        summary_b["avg_wait_time_regular_minutes"])
    row("Grid Overload Ticks",
        summary_a["grid_overload_ticks"],
        summary_b["grid_overload_ticks"],
        fmt="d")
    row("Fairness Score (Urgency Correlation)",
        summary_a["fairness_score"],
        summary_b["fairness_score"],
        fmt=".3f")

    print("-" * W)
    print(f"\n[*] OptiQ Network Events:")
    print(f"    Stations     : {net_sum['num_stations']}")
    print(f"    Preemptions  : {net_sum['total_preemptions']}  "
          f"(low-priority EVs evicted for critical arrivals)")
    print(f"    Diversions   : {net_sum['total_diversions']}  "
          f"(EVs rerouted + reserved at next station)")
    print(f"    Energy Total : {net_sum['total_power_delivered_kwh']:.1f} kWh")
    print()

    # Per-station breakdown
    print(f"{'Station':<10} {'Bays':<6} {'P_max kW':<10} {'Overloads':<10} {'Load %':<8}")
    print("-" * 46)
    for st in net_sum["stations"]:
        station_obj = network.get_station(st["station_id"])
        overloads = station_obj.overload_events if station_obj else "-"
        print(
            f"{st['station_id']:<10} "
            f"{st['num_bays']:<6} "
            f"{st['p_max']:<10.0f} "
            f"{overloads:<10} "
            f"{st['load_percentage']:<8.1f}%"
        )
    print("=" * W)

    # ── 5. Charts ─────────────────────────────────────────────────────────────
    try:
        plot_comparison_charts(
            baseline_logger=baseline_logger,
            decentralized_logger=decentralized_sim.logger,
            output_filepath=chart_output,
        )
    except Exception as e:
        print(f"[!] Warning: Chart generation skipped ({e})")

    print("\n[+] Benchmark complete.")


# ── CLI ───────────────────────────────────────────────────────────────────────

if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="OptiQ — Decentralized Multi-Station EV Fast-Charger Coordination"
    )
    parser.add_argument("--agents",    type=int,   default=40,
                        help="Total EV agents across all stations (default: 40)")
    parser.add_argument("--stations",  type=int,   default=3,
                        help="Number of charging stations in the network (default: 3)")
    parser.add_argument("--duration",  type=int,   default=120,
                        help="Simulation duration in minutes (default: 120)")
    parser.add_argument("--seed",      type=int,   default=42,
                        help="Random seed for reproducible traffic generation")
    parser.add_argument("--no-preempt", action="store_true",
                        help="Disable preemption (for ablation comparison)")
    parser.add_argument("--render",    action="store_true",
                        help="Launch live Pygame graphical visualization (optional)")
    parser.add_argument("--chart",     type=str,   default="benchmark_comparison.png",
                        help="Output filename for comparison charts")

    args = parser.parse_args()
    run_benchmark(
        num_agents=args.agents,
        num_stations=args.stations,
        sim_duration_minutes=args.duration,
        seed=args.seed,
        preemption_enabled=not args.no_preempt,
        render_gui=args.render,
        chart_output=args.chart,
    )
