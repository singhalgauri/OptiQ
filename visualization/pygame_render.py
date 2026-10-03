"""
PyGame live visual simulation module for Decentralized EV Fast-Charger Coordination (OptiQ).

Provides real-time graphical rendering of:
- EV agents approaching station along approach corridors
- Color-coded vehicle status based on battery level (<15% critical = red, etc.)
- Physical charging bays with active power allocations
- HUD displaying grid load %, P_max limit, and real-time urgency rankings
"""

from typing import Optional, Any
import math


class PygameRenderer:
    """
    Live visual simulation engine using PyGame.
    Gracefully handles headless environments where display/pygame is not installed.
    """

    def __init__(self, width: int = 1000, height: int = 650, title: str = "OptiQ — Decentralized EV Fast-Charger"):
        self.width = width
        self.height = height
        self.title = title
        self.screen = None
        self.clock = None
        self.font = None
        self.small_font = None
        self.is_initialized = False

    def init_display(self) -> bool:
        """Initializes Pygame display and fonts."""
        try:
            import pygame
            pygame.init()
            pygame.font.init()
            self.screen = pygame.display.set_mode((self.width, self.height))
            pygame.display.set_caption(self.title)
            self.clock = pygame.time.Clock()
            self.font = pygame.font.SysFont("Segoe UI, Arial", 18, bold=True)
            self.small_font = pygame.font.SysFont("Segoe UI, Arial", 14)
            self.is_initialized = True
            return True
        except Exception as e:
            print(f"[PygameRenderer] GUI display not available or pygame not installed: {e}")
            self.is_initialized = False
            return False

    def get_battery_color(self, battery_level: float):
        """Returns RGB color tuple according to battery status."""
        if battery_level < 0.15:
            return (239, 68, 68)     # Critical Red
        elif battery_level < 0.30:
            return (249, 115, 22)    # Orange
        elif battery_level < 0.60:
            return (234, 179, 8)     # Yellow
        else:
            return (34, 197, 94)     # Green

    def render_frame(self, simulator_state: Any) -> bool:
        """
        Renders a single simulation frame.
        Returns False if user closed the window, True otherwise.
        """
        if not self.is_initialized:
            return True

        import pygame

        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                return False

        # Background - Sleek Dark Palette
        self.screen.fill((15, 23, 42))  # Slate 900

        # Draw Header HUD
        station = getattr(simulator_state, "station", None)
        tick = getattr(simulator_state, "current_tick", 0)
        p_max = station.p_max if station else 150.0
        load_kw = station.current_load_kw if station else 0.0
        load_pct = station.load_percentage if station else 0.0

        title_surf = self.font.render(f"OptiQ: Decentralized EV Coordination  |  Tick: {tick} min", True, (248, 250, 252))
        self.screen.blit(title_surf, (30, 20))

        hud_info = f"Grid Load: {load_kw:.1f} / {p_max:.1f} kW ({load_pct:.1f}%)  |  Bays: {len(station.active_chargers)}/{station.num_bays}"
        hud_color = (239, 68, 68) if load_pct > 100.0 else (56, 189, 248)
        hud_surf = self.font.render(hud_info, True, hud_color)
        self.screen.blit(hud_surf, (30, 50))

        # Draw Charging Station Bays
        bay_w, bay_h = 140, 100
        start_x, bay_y = 60, 110

        for i in range(station.num_bays if station else 4):
            bx = start_x + i * (bay_w + 30)
            occupied = i < len(station.active_chargers)
            bay_agent = station.active_chargers[i] if occupied else None

            # Bay boundary
            border_color = (34, 197, 94) if occupied else (71, 85, 105)
            pygame.draw.rect(self.screen, (30, 41, 59), (bx, bay_y, bay_w, bay_h), border_radius=8)
            pygame.draw.rect(self.screen, border_color, (bx, bay_y, bay_w, bay_h), 2, border_radius=8)

            bay_label = self.small_font.render(f"Bay {i+1}", True, (148, 163, 184))
            self.screen.blit(bay_label, (bx + 10, bay_y + 10))

            if occupied and bay_agent:
                car_label = self.small_font.render(f"{bay_agent.agent_id} ({int(bay_agent.battery_level * 100)}%)", True, self.get_battery_color(bay_agent.battery_level))
                pwr_label = self.small_font.render(f"{bay_agent.allocated_power:.1f} kW", True, (56, 189, 248))
                self.screen.blit(car_label, (bx + 10, bay_y + 35))
                self.screen.blit(pwr_label, (bx + 10, bay_y + 60))
            else:
                free_label = self.small_font.render("[ AVAILABLE ]", True, (100, 116, 139))
                self.screen.blit(free_label, (bx + 10, bay_y + 45))

        # Draw Approaching & Waiting Vehicles
        active_agents = getattr(simulator_state, "active_agents", [])
        waiting = [ag for ag in active_agents if ag.status == "waiting"]
        en_route = [ag for ag in active_agents if ag.status == "en_route"]

        # Waiting Queue Panel
        pygame.draw.rect(self.screen, (24, 33, 47), (60, 240, 420, 360), border_radius=8)
        pygame.draw.rect(self.screen, (51, 65, 85), (60, 240, 420, 360), 1, border_radius=8)
        queue_hdr = self.font.render(f"Waiting Queue ({len(waiting)} EVs)", True, (226, 232, 240))
        self.screen.blit(queue_hdr, (80, 255))

        for idx, ag in enumerate(waiting[:7]):
            qy = 295 + idx * 42
            urgency = ag.compute_urgency_score() if hasattr(ag, "compute_urgency_score") else 0.0
            info = f"{ag.agent_id} | Bat: {int(ag.battery_level*100)}% | Urgency: {urgency:.2f} | Wait: {ag.wait_time_ticks}m"
            color = self.get_battery_color(ag.battery_level)
            txt = self.small_font.render(info, True, color)
            self.screen.blit(txt, (80, qy))

        # En Route Radar Panel
        pygame.draw.rect(self.screen, (24, 33, 47), (510, 240, 430, 360), border_radius=8)
        pygame.draw.rect(self.screen, (51, 65, 85), (510, 240, 430, 360), 1, border_radius=8)
        radar_hdr = self.font.render(f"Approaching Broadcast Zone ({len(en_route)} EVs)", True, (226, 232, 240))
        self.screen.blit(radar_hdr, (530, 255))

        for idx, ag in enumerate(en_route[:7]):
            ry = 295 + idx * 42
            eta = ag.get_arrival_estimate() * 60 if hasattr(ag, "get_arrival_estimate") else 0.0
            info = f"{ag.agent_id} | Dist: {ag.distance_to_station:.1f}km | ETA: {eta:.0f}m | Bat: {int(ag.battery_level*100)}%"
            color = self.get_battery_color(ag.battery_level)
            txt = self.small_font.render(info, True, color)
            self.screen.blit(txt, (530, ry))

        pygame.display.flip()
        if self.clock:
            self.clock.tick(30)  # 30 FPS cap
        return True

    def close(self) -> None:
        """Shuts down Pygame instance."""
        if self.is_initialized:
            import pygame
            pygame.quit()
            self.is_initialized = False
