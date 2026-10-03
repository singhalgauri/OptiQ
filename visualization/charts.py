"""
Charts module for Decentralized EV Fast-Charger Coordination (OptiQ).

Generates high-resolution Matplotlib comparison charts evaluating:
1. Average wait times (Overall vs. Critical <15% Battery agents)
2. Grid power load over time vs Transformer Thermal Cap (P_max)
3. Fairness score and priority alignment
"""

from typing import Any, Optional
import matplotlib.pyplot as plt


def plot_comparison_charts(
    baseline_logger: Any,
    decentralized_logger: Any,
    output_filepath: Optional[str] = "benchmark_comparison.png",
    show: bool = False,
) -> None:
    """
    Renders a 3-panel comparison figure between Run A (Baseline FCFS) and Run B (Decentralized OptiQ).
    """
    base_summary = baseline_logger.summary()
    dec_summary = decentralized_logger.summary()

    plt.style.use("seaborn-v0_8-whitegrid" if "seaborn-v0_8-whitegrid" in plt.style.available else "default")
    fig, axes = plt.subplots(1, 3, figsize=(18, 5))

    # --- Chart 1: Average Wait Time Comparison ---
    categories = ["All Agents", "Critical (<15% SoC)"]
    fcfs_waits = [base_summary["avg_wait_time_total_minutes"], base_summary["avg_wait_time_critical_minutes"]]
    dec_waits = [dec_summary["avg_wait_time_total_minutes"], dec_summary["avg_wait_time_critical_minutes"]]

    x = range(len(categories))
    width = 0.35

    axes[0].bar([p - width/2 for p in x], fcfs_waits, width=width, label="Run A: FCFS Baseline", color="#ef4444", alpha=0.85)
    axes[0].bar([p + width/2 for p in x], dec_waits, width=width, label="Run B: Decentralized (OptiQ)", color="#10b981", alpha=0.85)
    axes[0].set_ylabel("Average Wait Time (Minutes)")
    axes[0].set_title("Wait Time Comparison by Battery Criticality", fontsize=13, fontweight="bold")
    axes[0].set_xticks(x)
    axes[0].set_xticklabels(categories)
    axes[0].legend()
    axes[0].grid(True, linestyle="--", alpha=0.5)

    # --- Chart 2: Grid Load Over Time vs Transformer Limit ---
    ticks_b = [t["tick"] for t in baseline_logger.tick_history]
    load_b = [t["total_allocated_kw"] for t in baseline_logger.tick_history]
    load_d = [t["total_allocated_kw"] for t in decentralized_logger.tick_history]
    p_max = baseline_logger.tick_history[0]["grid_cap_kw"] if baseline_logger.tick_history else 150.0

    axes[1].plot(ticks_b, load_b, label="Run A: Unmanaged Power", color="#ef4444", linestyle="--", linewidth=1.8)
    axes[1].plot(ticks_b, load_d, label="Run B: Coordinated Power", color="#10b981", linewidth=2.0)
    axes[1].axhline(y=p_max, color="#b91c1c", linestyle=":", linewidth=2.0, label=f"Transformer Limit (P_max={p_max} kW)")
    axes[1].set_xlabel("Simulation Tick (Minutes)")
    axes[1].set_ylabel("Total Grid Load (kW)")
    axes[1].set_title("Grid Transformer Stress & Overload Events", fontsize=13, fontweight="bold")
    axes[1].legend()
    axes[1].grid(True, linestyle="--", alpha=0.5)

    # --- Chart 3: Fairness & Overload Metrics Summary ---
    metric_labels = ["Grid Overload\nTicks", "Fairness Score\n(Urgency Corr.)"]
    fcfs_metrics = [base_summary["grid_overload_ticks"], max(0.0, base_summary["fairness_score"])]
    dec_metrics = [dec_summary["grid_overload_ticks"], max(0.0, dec_summary["fairness_score"])]

    x2 = range(len(metric_labels))
    axes[2].bar([p - width/2 for p in x2], fcfs_metrics, width=width, label="Run A: FCFS", color="#ef4444", alpha=0.85)
    axes[2].bar([p + width/2 for p in x2], dec_metrics, width=width, label="Run B: OptiQ", color="#10b981", alpha=0.85)
    axes[2].set_title("System Safety & Fairness Metrics", fontsize=13, fontweight="bold")
    axes[2].set_xticks(x2)
    axes[2].set_xticklabels(metric_labels)
    axes[2].legend()
    axes[2].grid(True, linestyle="--", alpha=0.5)

    plt.tight_layout()

    if output_filepath:
        plt.savefig(output_filepath, dpi=300)
        print(f"[Charts] Successfully generated comparison chart: {output_filepath}")

    if show:
        plt.show()
    plt.close()
