"""
Main entry point for Decentralized EV Fast-Charger Coordination (OptiQ).

Executes the Section 7 benchmark experiment comparing:
- Run A (Baseline): First-Come-First-Served, unmanaged grid draw
- Run B (Your system): Decentralized urgency-based negotiation + grid-aware power splitting
"""

import argparse
import sys
from simulation.scenario_generator import ScenarioGenerator
from simulation.simulator import Simulator
from baseline.fcfs_baseline import FCFSSimulator
from visualization.charts import plot_comparison_charts
from visualization.pygame_render import PygameRenderer


def run_benchmark(
    num_agents: int = 20,
    sim_duration_minutes: int = 120,
    seed: int = 42,
    render_gui: bool = False,
    chart_output: str = "benchmark_comparison.png",
):
    print("=" * 70)
    print("   OptiQ — Decentralized Multi-Agent EV Fast-Charger Coordination   ")
    print("             KPIT Technologies | K-Impact 2.0 Benchmark             ")
    print("=" * 70)
    print(f"[*] Configuration: {num_agents} EVs | {sim_duration_minutes} min simulation | 4 Bays | P_max=150 kW\n")

    # 1. Generate identical traffic arrival scenario for both runs
    generator = ScenarioGenerator(seed=seed)
    scenario = generator.generate_benchmark_scenario(
        num_agents=num_agents,
        sim_duration_minutes=sim_duration_minutes,
        critical_battery_ratio=0.25,
    )

    # 2. Run Baseline (Run A)
    print("[*] Executing Run A: First-Come-First-Served (FCFS Baseline)...")
    baseline_sim = FCFSSimulator(num_bays=4, p_max=150.0)
    baseline_sim.load_scenario(scenario)
    baseline_logger = baseline_sim.run(total_ticks=sim_duration_minutes)
    summary_a = baseline_logger.summary()
    print("    -> Run A complete.")

    # 3. Run Decentralized System (Run B)
    print("[*] Executing Run B: Decentralized Multi-Agent Coordination (OptiQ)...")
    decentralized_sim = Simulator()
    decentralized_sim.load_scenario(scenario)

    renderer = None
    if render_gui:
        renderer = PygameRenderer()
        renderer.init_display()

    for _ in range(sim_duration_minutes):
        decentralized_sim.step()
        if renderer and renderer.is_initialized:
            if not renderer.render_frame(decentralized_sim):
                print("[!] GUI display closed by user.")
                break

    if renderer:
        renderer.close()

    summary_b = decentralized_sim.logger.summary()
    print("    -> Run B complete.\n")

    # 4. Display Results Table
    print("=" * 70)
    print(f"{'Metric':<38} | {'Run A (Baseline)':<14} | {'Run B (OptiQ)':<14}")
    print("-" * 70)
    print(f"{'Avg Wait Time (All Agents, min)':<38} | {summary_a['avg_wait_time_total_minutes']:<14.1f} | {summary_b['avg_wait_time_total_minutes']:<14.1f}")
    print(f"{'Avg Wait Time (<15% Critical, min)':<38} | {summary_a['avg_wait_time_critical_minutes']:<14.1f} | {summary_b['avg_wait_time_critical_minutes']:<14.1f}")
    print(f"{'Grid Overload Ticks (Transformer Stress)':<38} | {summary_a['grid_overload_ticks']:<14} | {summary_b['grid_overload_ticks']:<14}")
    print(f"{'Fairness Score (Urgency Alignment)':<38} | {summary_a['fairness_score']:<14.2f} | {summary_b['fairness_score']:<14.2f}")
    print("=" * 70)

    # 5. Generate Visual Charts
    try:
        plot_comparison_charts(
            baseline_logger=baseline_logger,
            decentralized_logger=decentralized_sim.logger,
            output_filepath=chart_output,
        )
    except Exception as e:
        print(f"[!] Warning: Chart generation skipped ({e})")

    print("\n[+] Benchmark finished successfully.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="OptiQ Decentralized EV Fast-Charger Fairness Simulation")
    parser.add_argument("--agents", type=int, default=20, help="Number of EV agents to simulate")
    parser.add_argument("--duration", type=int, default=120, help="Simulation duration in minutes")
    parser.add_argument("--seed", type=int, default=42, help="Random seed for reproducible traffic generation")
    parser.add_argument("--render", action="store_true", help="Launch live Pygame graphical visualization")
    parser.add_argument("--chart", type=str, default="benchmark_comparison.png", help="Filename for output comparison charts")

    args = parser.parse_args()
    run_benchmark(
        num_agents=args.agents,
        sim_duration_minutes=args.duration,
        seed=args.seed,
        render_gui=args.render,
        chart_output=args.chart,
    )
