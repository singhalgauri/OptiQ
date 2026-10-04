"""
Scenario generator module for Decentralized EV Fast-Charger Coordination (OptiQ).

Generates realistic EV arrival profiles, battery levels, distances, and charging requests
for running repeatable simulation benchmarks.

Supports both single-station (original) and multi-station network scenarios.
"""

import random
from typing import List, Dict, Any, Tuple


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

    def generate_multi_station_scenario(
        self,
        num_agents: int = 40,
        num_stations: int = 3,
        sim_duration_minutes: int = 120,
        critical_battery_ratio: float = 0.25,
        station_spacing_km: float = 10.0,
        selfish_ratio: float = 0.05,
        no_show_ratio: float = 0.05,
    ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        """
        Generate a multi-station network scenario.

        Stations are placed along a 1-D road at intervals of `station_spacing_km`.
        Each EV is assigned to the station closest to its spawn point.

        Parameters
        ----------
        num_agents : int
            Total number of EV agents across all stations.
        num_stations : int
            Number of charging stations in the network.
        sim_duration_minutes : int
            Simulation window length in minutes.
        critical_battery_ratio : float
            Fraction of agents with critically low battery (< 15 %).
        station_spacing_km : float
            Distance between consecutive stations on the road (km).
        selfish_ratio : float
            Fraction of agents that underreport their battery (adversarial).
        no_show_ratio : float
            Fraction of agents that reserve a slot but never arrive.

        Returns
        -------
        Tuple[List[Dict], List[Dict]]
            (agents_data, stations_config)
            - agents_data: one dict per EV, sorted by arrival tick, each includes
              'station_id' so the simulator knows which station the EV targets.
            - stations_config: one dict per station with location and capacity info.
        """
        # ── Build station configs ────────────────────────────────────────────
        stations_config: List[Dict[str, Any]] = []
        for s in range(num_stations):
            stations_config.append({
                "station_id": f"CS_{s+1:02d}",
                "location_km": s * station_spacing_km,
                "num_bays": self.rng.choice([3, 4, 5]),
                "p_max": self.rng.choice([120.0, 150.0, 200.0]),
                "broadcast_range": 5.0,
            })

        # ── Build agent configs ──────────────────────────────────────────────
        agents_data: List[Dict[str, Any]] = []
        road_length_km = (num_stations - 1) * station_spacing_km

        for i in range(num_agents):
            agent_id = f"EV_{i+1:02d}"
            arrival_minute = self.rng.randint(0, sim_duration_minutes - 20)

            # Battery level
            if self.rng.random() < critical_battery_ratio:
                battery_level = round(self.rng.uniform(0.05, 0.14), 3)
            else:
                battery_level = round(self.rng.uniform(0.15, 0.60), 3)

            # Spawn position along the road
            spawn_km = round(self.rng.uniform(0.0, road_length_km if road_length_km > 0 else 1.0), 2)

            # Find nearest station
            nearest = min(stations_config, key=lambda st: abs(st["location_km"] - spawn_km))
            distance_to_station = round(abs(nearest["location_km"] - spawn_km) + self.rng.uniform(0.1, 2.0), 2)

            speed = self.rng.choice([40.0, 50.0, 60.0])
            reputation = round(self.rng.uniform(0.6, 1.0), 2)
            power_request = self.rng.choice([50.0, 75.0, 100.0])

            # Adversarial behaviour flags
            is_selfish = self.rng.random() < selfish_ratio
            will_no_show = (not is_selfish) and (self.rng.random() < no_show_ratio)

            agents_data.append({
                "agent_id": agent_id,
                "arrival_tick": arrival_minute,
                "battery_level": battery_level,
                "distance_to_station": distance_to_station,
                "speed": speed,
                "reputation": reputation,
                "power_request": power_request,
                "station_id": nearest["station_id"],
                "selfish": is_selfish,
                "will_no_show": will_no_show,
            })

        agents_data.sort(key=lambda x: x["arrival_tick"])
        return agents_data, stations_config
