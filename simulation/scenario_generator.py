"""
Scenario generator module for Decentralized EV Fast-Charger Coordination (OptiQ).

Generates realistic EV arrival profiles, battery levels, distances, and charging requests
for running repeatable simulation benchmarks.
"""

import random
from typing import List, Dict, Any


class ScenarioGenerator:
    """
    Generates synthetic EV arrival scenarios for simulation testing.
    """

    def __init__(self, seed: int = 42):
        self.seed = seed
        self.rng = random.Random(seed)

    def set_seed(self, seed: int) -> None:
        """Sets random seed for reproducible benchmark runs."""
        self.seed = seed
        self.rng = random.Random(seed)

    def generate_benchmark_scenario(
        self,
        num_agents: int = 20,
        sim_duration_minutes: int = 120,
        critical_battery_ratio: float = 0.25,
    ) -> List[Dict[str, Any]]:
        """
        Generates the standard Phase 1 / Section 7 experiment scenario:
        - 20 EV agents arrive randomly over a simulated 2-hour window
        - Critical battery (<15%) distributed according to critical_battery_ratio
        - Distances between 0.5 km and 10.0 km
        - Power request standard fast charging (50 kW to 100 kW)

        Returns:
            List[Dict[str, Any]]: Config dictionaries sorted by arrival tick.
        """
        agents_data = []

        for i in range(num_agents):
            agent_id = f"EV_{i+1:02d}"
            # Random arrival minute within the simulation window
            arrival_minute = self.rng.randint(0, sim_duration_minutes - 20)

            # Assign battery levels: some critical (< 15%), remainder standard (15% - 60%)
            if self.rng.random() < critical_battery_ratio:
                battery_level = round(self.rng.uniform(0.05, 0.14), 3)  # Critical
            else:
                battery_level = round(self.rng.uniform(0.15, 0.60), 3)

            distance = round(self.rng.uniform(0.5, 8.0), 2)  # Distance in km
            speed = self.rng.choice([40.0, 50.0, 60.0])      # km/h
            reputation = round(self.rng.uniform(0.8, 1.2), 2)
            power_request = self.rng.choice([50.0, 75.0, 100.0])  # Fast charger request

            agents_data.append({
                "agent_id": agent_id,
                "arrival_tick": arrival_minute,
                "battery_level": battery_level,
                "distance_to_station": distance,
                "speed": speed,
                "reputation": reputation,
                "power_request": power_request,
            })

        # Sort by arrival time
        agents_data.sort(key=lambda x: x["arrival_tick"])
        return agents_data
