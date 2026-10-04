"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  ROAD_NODES,
  ROAD_EDGES,
  INT_A_X,
  INT_B_X,
  HWY_Y,
  LANE_TOP,
  LANE_BOT,
  DIV_X,
  LANE_DIV_SB,
  LANE_DIV_NB,
} from "@/lib/roadGraph";
import { SimCar, createCar, tickCars, CarDirection } from "@/lib/simulationEngine";

// ── Simulation constants ───────────────────────────────────────────────────────
const SPAWN_INTERVAL_MS = 1800;
const MAX_CARS = 16;
const CAR_DRAW_SIZE = 44; // car_sprite.png is 500x500, car inside is ~21x42px rendered

// ── Layout constants ───────────────────────────────────────────────────────────
const ROAD_W = 56; // Half-width of 2-lane road (total 112px wide)

// EV charger bays
// Station A: North of Intersection A
const CHARGER_A = [
  { x: 250, y: 120, label: "Bay A1" },
  { x: 300, y: 120, label: "Bay A2" },
  { x: 350, y: 120, label: "Bay A3" },
];

// Station B: South of Intersection B (flipped to South side)
const CHARGER_B = [
  { x: 1050, y: 580, label: "Bay B1" },
  { x: 1100, y: 580, label: "Bay B2" },
  { x: 1150, y: 580, label: "Bay B3" },
];

// ── Drawing primitives ─────────────────────────────────────────────────────────

function asphalt(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r = 0
) {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, "#3a3a3a");
  g.addColorStop(0.5, "#272727");
  g.addColorStop(1, "#3a3a3a");
  ctx.fillStyle = g;
  if (r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }
}

function kerbStripe(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number
) {
  ctx.strokeStyle = "#eab308";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function dashedCentreLine(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number
) {
  ctx.save();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.65)";
  ctx.lineWidth = 2.5;
  ctx.setLineDash([20, 14]);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// ── Scene rendering ───────────────────────────────────────────────────────────

function drawTerrain(ctx: CanvasRenderingContext2D) {
  // Rich lush grass gradient
  const g = ctx.createLinearGradient(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  g.addColorStop(0, "#194a1d");
  g.addColorStop(0.5, "#235824");
  g.addColorStop(1, "#194a1d");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  // Subtle landscape noise texture
  ctx.fillStyle = "rgba(0, 0, 0, 0.04)";
  for (let i = 0; i < 600; i++) {
    ctx.beginPath();
    ctx.arc(
      (i * 137.5) % CANVAS_WIDTH,
      (i * 83.1) % CANVAS_HEIGHT,
      1.4,
      0,
      Math.PI * 2
    );
    ctx.fill();
  }

  // Decorative trees/hedges along perimeter
  const trees = [
    [100, 80], [180, 60], [450, 70], [550, 90], [800, 60], [920, 80], [1250, 60], [1320, 90],
    [80, 620], [160, 640], [440, 630], [580, 610], [820, 640], [950, 620], [1260, 630], [1340, 610],
  ];
  for (const [tx, ty] of trees) {
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath();
    ctx.ellipse(tx + 4, ty + 6, 16, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    const tg = ctx.createRadialGradient(tx - 3, ty - 3, 2, tx, ty, 18);
    tg.addColorStop(0, "#4ade80");
    tg.addColorStop(0.7, "#166534");
    tg.addColorStop(1, "#14532d");
    ctx.fillStyle = tg;
    ctx.beginPath();
    ctx.arc(tx, ty, 16, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMainHighway(ctx: CanvasRenderingContext2D) {
  const roadTop = HWY_Y - ROAD_W;
  const roadBottom = HWY_Y + ROAD_W;
  const roadH = roadBottom - roadTop;

  // Road drop shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.fillRect(0, roadTop + 5, CANVAS_WIDTH, roadH + 6);

  // Highway Asphalt (stretches across entire canvas)
  asphalt(ctx, 0, roadTop, CANVAS_WIDTH, roadH);

  // Kerb lines
  kerbStripe(ctx, 0, roadTop + 2, CANVAS_WIDTH, roadTop + 2);
  kerbStripe(ctx, 0, roadBottom - 2, CANVAS_WIDTH, roadBottom - 2);

  // Centre dashed divider line (y = 350)
  dashedCentreLine(ctx, 0, HWY_Y, CANVAS_WIDTH, HWY_Y);

  // Lane Direction Arrows
  ctx.fillStyle = "rgba(255, 255, 255, 0.15)";
  ctx.font = "bold 15px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let ax = 120; ax < CANVAS_WIDTH; ax += 180) {
    // Skip inside intersections to keep them clean
    if (Math.abs(ax - INT_A_X) < 70 || Math.abs(ax - INT_B_X) < 70 || Math.abs(ax - DIV_X) < 70) {
      continue;
    }
    // Top lane (Eastbound →)
    ctx.fillText("──►", ax, LANE_TOP);
    // Bottom lane (Westbound ◄──)
    ctx.fillText("◄──", ax, LANE_BOT);
  }
}

function drawVerticalCrossRoad(ctx: CanvasRenderingContext2D) {
  const armLeft = DIV_X - ROAD_W;
  const armW = ROAD_W * 2;

  // Vertical road drop shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
  ctx.fillRect(armLeft + 5, 0, armW + 6, CANVAS_HEIGHT);

  // Vertical asphalt
  asphalt(ctx, armLeft, 0, armW, CANVAS_HEIGHT);

  // Kerb stripes
  kerbStripe(ctx, armLeft + 2, 0, armLeft + 2, CANVAS_HEIGHT);
  kerbStripe(ctx, armLeft + armW - 2, 0, armLeft + armW - 2, CANVAS_HEIGHT);

  // Centre dashed line
  dashedCentreLine(ctx, DIV_X, 0, DIV_X, CANVAS_HEIGHT);

  // Lane direction indicators on vertical cross road
  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  ctx.font = "bold 14px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  for (let ay = 80; ay < CANVAS_HEIGHT; ay += 160) {
    if (Math.abs(ay - HWY_Y) < 70) continue;
    // Southbound lane (x = 685)
    ctx.fillText("▼", LANE_DIV_SB, ay);
    // Northbound lane (x = 715)
    ctx.fillText("▲", LANE_DIV_NB, ay);
  }

  // Cross-road intersection box marking
  ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(armLeft, HWY_Y - ROAD_W, armW, ROAD_W * 2);

  // Center badge
  ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
  ctx.beginPath();
  ctx.roundRect(DIV_X - 44, HWY_Y - 14, 88, 28, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.4)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#38bdf8";
  ctx.font = "bold 10px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("CROSS-ROAD", DIV_X, HWY_Y);
}

function drawFourWayIntersection(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  label: string,
  accent: string,
  tick: number,
  chargerSide: "north" | "south"
) {
  const hw = ROAD_W; // 56px half-width
  const armL = 190;

  // North arm asphalt
  asphalt(ctx, cx - hw, cy - hw - armL, hw * 2, armL);
  // South arm asphalt
  asphalt(ctx, cx - hw, cy + hw, hw * 2, armL);

  // North arm kerbs
  kerbStripe(ctx, cx - hw + 2, cy - hw - armL, cx - hw + 2, cy - hw);
  kerbStripe(ctx, cx + hw - 2, cy - hw - armL, cx + hw - 2, cy - hw);
  dashedCentreLine(ctx, cx, cy - hw - armL, cx, cy - hw);

  // South arm kerbs
  kerbStripe(ctx, cx - hw + 2, cy + hw, cx - hw + 2, cy + hw + armL);
  kerbStripe(ctx, cx + hw - 2, cy + hw, cx + hw - 2, cy + hw + armL);
  dashedCentreLine(ctx, cx, cy + hw, cx, cy + hw + armL);

  // Central intersection box
  asphalt(ctx, cx - hw, cy - hw, hw * 2, hw * 2);

  // Crosswalk markings (zebra stripes on all 4 arms)
  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  for (let i = 0; i < 4; i++) {
    // West approach
    ctx.fillRect(cx - hw - 14, cy - hw + i * 26 + 6, 10, 16);
    // East approach
    ctx.fillRect(cx + hw + 4,  cy - hw + i * 26 + 6, 10, 16);
    // North approach
    ctx.fillRect(cx - hw + i * 26 + 6, cy - hw - 14, 16, 10);
    // South approach
    ctx.fillRect(cx - hw + i * 26 + 6, cy + hw + 4,  16, 10);
  }

  // Traffic lights at 4 corners
  const sigPhase = Math.sin(tick * 0.002);
  const ewGreen = sigPhase > 0;
  const sigPositions = [
    { sx: cx - hw - 10, sy: cy - hw - 10, green: ewGreen },
    { sx: cx + hw + 10, sy: cy - hw - 10, green: !ewGreen },
    { sx: cx - hw - 10, sy: cy + hw + 10, green: !ewGreen },
    { sx: cx + hw + 10, sy: cy + hw + 10, green: ewGreen },
  ];

  for (const { sx, sy, green } of sigPositions) {
    const col = green ? "#22c55e" : "#ef4444";
    // Pole
    ctx.fillStyle = "#334155";
    ctx.fillRect(sx - 3, sy - 3, 6, 16);
    // Signal lamp
    ctx.beginPath();
    ctx.arc(sx, sy - 5, 5, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    // Signal glow
    const g = ctx.createRadialGradient(sx, sy - 5, 1, sx, sy - 5, 12);
    g.addColorStop(0, col + "88");
    g.addColorStop(1, col + "00");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy - 5, 12, 0, Math.PI * 2);
    ctx.fill();
  }

  // Intersection accent glow
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, hw * 1.5);
  glow.addColorStop(0, accent + "22");
  glow.addColorStop(1, accent + "00");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, hw * 1.5, 0, Math.PI * 2);
  ctx.fill();

  // Name Badge
  const badgeY = chargerSide === "north" ? cy + hw + 60 : cy - hw - 60;
  ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
  ctx.beginPath();
  ctx.roundRect(cx - 65, badgeY - 14, 130, 28, 6);
  ctx.fill();
  ctx.strokeStyle = accent + "66";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 11px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, cx, badgeY);
}

function drawEVChargingHub(
  ctx: CanvasRenderingContext2D,
  chargers: { x: number; y: number; label: string }[],
  hubTitle: string,
  hubY: number,
  centerX: number,
  side: "north" | "south",
  tick: number
) {
  // Hub background pad
  const padW = 200;
  const padH = 80;
  const padX = centerX - padW / 2;
  const padY = hubY - padH / 2;

  ctx.fillStyle = "rgba(6, 78, 59, 0.35)";
  ctx.beginPath();
  ctx.roundRect(padX - 4, padY - 4, padW + 8, padH + 8, 12);
  ctx.fill();
  ctx.strokeStyle = "rgba(52, 211, 153, 0.5)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Title header
  ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
  const headerY = side === "north" ? padY - 16 : padY + padH + 4;
  ctx.beginPath();
  ctx.roundRect(centerX - 80, headerY, 160, 22, 5);
  ctx.fill();
  ctx.strokeStyle = "rgba(52, 211, 153, 0.6)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#34d399";
  ctx.font = "bold 11px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`⚡ ${hubTitle}`, centerX, headerY + 11);

  // Render individual charging bays
  for (const c of chargers) {
    const pulse = 0.5 + 0.5 * Math.sin(tick * 0.003 + c.x * 0.05);

    // Bay parking box
    ctx.fillStyle = "rgba(16, 185, 129, 0.15)";
    ctx.beginPath();
    ctx.roundRect(c.x - 22, c.y - 18, 44, 36, 6);
    ctx.fill();
    ctx.strokeStyle = "rgba(52, 211, 153, 0.4)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Charging station pillar
    ctx.fillStyle = "#064e3b";
    ctx.beginPath();
    ctx.roundRect(c.x - 8, c.y - 14, 16, 28, 3);
    ctx.fill();

    // Screen
    ctx.fillStyle = `hsl(${140 + pulse * 25}, 90%, 55%)`;
    ctx.beginPath();
    ctx.roundRect(c.x - 5, c.y - 10, 10, 12, 2);
    ctx.fill();

    // Lightning bolt
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("⚡", c.x, c.y + 4);

    // Glow halo
    const g = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, 28);
    g.addColorStop(0, `rgba(52, 211, 153, ${0.45 * pulse})`);
    g.addColorStop(1, "rgba(52, 211, 153, 0)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c.x, c.y, 28, 0, Math.PI * 2);
    ctx.fill();

    // Label
    ctx.fillStyle = "#94a3b8";
    ctx.font = "9px monospace";
    ctx.fillText(c.label, c.x, c.y + 24);
  }
}

// ── Car drawing ───────────────────────────────────────────────────────────────

function drawCar(
  ctx: CanvasRenderingContext2D,
  car: SimCar,
  carImg: HTMLImageElement | null,
  tick: number
) {
  ctx.save();
  ctx.translate(car.x, car.y);

  // car.rotation is the angle of motion (0 = East, PI = West, PI/2 = South, -PI/2 = North).
  // car_sprite.png is oriented facing UP (-Y direction).
  // Adding Math.PI / 2 rotates the sprite so its front points in the direction of motion.
  ctx.rotate(car.rotation + Math.PI / 2);

  // Car ground shadow
  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
  ctx.beginPath();
  ctx.ellipse(3, 4, 11, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (carImg && carImg.complete && carImg.naturalWidth > 0) {
    // 1. Draw base transparent PNG car
    ctx.drawImage(
      carImg,
      -CAR_DRAW_SIZE / 2,
      -CAR_DRAW_SIZE / 2,
      CAR_DRAW_SIZE,
      CAR_DRAW_SIZE
    );

    // 2. Tint with car's distinct color using source-atop
    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    ctx.fillStyle = car.color;
    ctx.globalAlpha = 0.35;
    ctx.fillRect(
      -CAR_DRAW_SIZE / 2,
      -CAR_DRAW_SIZE / 2,
      CAR_DRAW_SIZE,
      CAR_DRAW_SIZE
    );
    ctx.restore();

    // 3. Re-draw subtle highlights to preserve window reflection & headlight detail
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.drawImage(
      carImg,
      -CAR_DRAW_SIZE / 2,
      -CAR_DRAW_SIZE / 2,
      CAR_DRAW_SIZE,
      CAR_DRAW_SIZE
    );
    ctx.restore();
  } else {
    // High-fidelity fallback vector car
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.roundRect(-10, -18, 20, 36, 5);
    ctx.fill();

    // Windshield
    ctx.fillStyle = "rgba(186, 230, 253, 0.8)";
    ctx.beginPath();
    ctx.roundRect(-8, -14, 16, 10, 2);
    ctx.fill();

    // Headlights (Front is top: y = -18)
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.arc(-7, -17, 2, 0, Math.PI * 2);
    ctx.arc(7, -17, 2, 0, Math.PI * 2);
    ctx.fill();

    // Tail lights (Rear is bottom: y = 18)
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(-7, 17, 2, 0, Math.PI * 2);
    ctx.arc(7, 17, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Battery indicator strip below car rear
  const bW = 16;
  const bH = 3;
  const bY = 20;
  ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
  ctx.beginPath();
  ctx.roundRect(-bW / 2, bY, bW, bH, 1);
  ctx.fill();

  const batteryColor =
    car.batteryLevel < 0.25
      ? "#ef4444"
      : car.batteryLevel < 0.5
      ? "#facc15"
      : "#34d399";
  ctx.fillStyle = batteryColor;
  ctx.beginPath();
  ctx.roundRect(-bW / 2, bY, bW * Math.max(0.05, car.batteryLevel), bH, 1);
  ctx.fill();

  // Charging indicator pulse
  if (car.status === "charging") {
    const p = 0.5 + 0.5 * Math.sin(tick * 0.012);
    ctx.fillStyle = `rgba(52, 211, 153, ${p})`;
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("⚡", 0, -22);
  }

  ctx.restore();
}

// ── HUD & Legend ──────────────────────────────────────────────────────────────

function drawHUD(ctx: CanvasRenderingContext2D, cars: SimCar[], tick: number) {
  ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
  ctx.beginPath();
  ctx.roundRect(14, 14, 230, 160, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.4)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#38bdf8";
  ctx.font = "bold 12px monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("OptiQ  EV Traffic Sim", 26, 24);

  const rows = [
    `Active vehicles  : ${cars.length}`,
    `EVs Charging     : ${cars.filter((c) => c.status === "charging").length}`,
    `West ──► East    : ${cars.filter((c) => c.direction === "A_to_B").length}`,
    `East ──► West    : ${cars.filter((c) => c.direction === "B_to_A").length}`,
    `North ──► South  : ${cars.filter((c) => c.direction === "N_to_S").length}`,
    `South ──► North  : ${cars.filter((c) => c.direction === "S_to_N").length}`,
  ];

  ctx.fillStyle = "#94a3b8";
  ctx.font = "10px monospace";
  rows.forEach((r, i) => ctx.fillText(r, 26, 44 + i * 16));

  const s = Math.floor(tick / 16.67);
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "bold 10px monospace";
  ctx.fillText(`Sim timer : ${mm}:${ss}`, 26, 148);
}

function drawLegend(ctx: CanvasRenderingContext2D) {
  const lx = CANVAS_WIDTH - 176;
  const ly = 14;

  ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
  ctx.beginPath();
  ctx.roundRect(lx, ly, 162, 110, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(167, 139, 250, 0.4)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#a78bfa";
  ctx.font = "bold 10px monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("Status & Nodes", lx + 12, ly + 10);

  const items = [
    { col: "#34d399", txt: "Charging ⚡" },
    { col: "#38bdf8", txt: "En Route  ──►" },
    { col: "#facc15", txt: "Low Battery" },
    { col: "#ef4444", txt: "Critical Bat 🔴" },
  ];
  items.forEach(({ col, txt }, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(lx + 20, ly + 32 + i * 18, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "9px sans-serif";
    ctx.fillText(txt, lx + 32, ly + 27 + i * 18);
  });
}

function drawDebugGraph(ctx: CanvasRenderingContext2D) {
  // Edges
  ROAD_EDGES.forEach((e) => {
    const a = ROAD_NODES.find((n) => n.id === e.from);
    const b = ROAD_NODES.find((n) => n.id === e.to);
    if (!a || !b) return;

    ctx.strokeStyle =
      e.roadType === "highway"
        ? "rgba(251, 191, 36, 0.7)"
        : e.roadType === "internal"
        ? "rgba(52, 211, 153, 0.7)"
        : "rgba(96, 165, 250, 0.7)";
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);
  });

  // Nodes
  const typeColor: Record<string, string> = {
    road_intersection: "#f59e0b",
    charging_station: "#34d399",
    road_waypoint: "#8b5cf6",
    spawn: "#fb923c",
  };

  ROAD_NODES.forEach((n) => {
    ctx.fillStyle = typeColor[n.type] ?? "#ffffff";
    ctx.beginPath();
    ctx.arc(n.x, n.y, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 1;
    ctx.stroke();

    if (n.label) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.85)";
      ctx.font = "bold 8px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(n.id, n.x, n.y - 7);
    }
  });
}

// ── Main SimMap Component ──────────────────────────────────────────────────────

export default function SimMap({ showGraph = false }: { showGraph?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const carsRef = useRef<SimCar[]>([]);
  const tickRef = useRef(0);
  const lastTsRef = useRef<number | null>(null);
  const spawnTimerRef = useRef(0);
  const carImgRef = useRef<HTMLImageElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [showDebug, setShowDebug] = useState(showGraph);

  // Preload transparent PNG car sprite
  useEffect(() => {
    const img = new Image();
    img.src = "/car_sprite.png";
    img.onload = () => {
      carImgRef.current = img;
    };
  }, []);

  const render = useCallback(
    (ts: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dt = Math.min(lastTsRef.current ? ts - lastTsRef.current : 16, 100);
      lastTsRef.current = ts;
      tickRef.current += dt;
      const tick = tickRef.current;

      // Spawn cars across all 4 corridors (Highway Eastbound, Westbound, & Cross-road North/South)
      spawnTimerRef.current += dt;
      if (spawnTimerRef.current > SPAWN_INTERVAL_MS && carsRef.current.length < MAX_CARS) {
        spawnTimerRef.current = 0;
        const directions: CarDirection[] = ["A_to_B", "B_to_A", "N_to_S", "S_to_N"];
        // 40% Eastbound, 40% Westbound, 10% Northbound, 10% Southbound
        const rand = Math.random();
        const dir: CarDirection =
          rand < 0.4
            ? "A_to_B"
            : rand < 0.8
            ? "B_to_A"
            : rand < 0.9
            ? "N_to_S"
            : "S_to_N";
        carsRef.current.push(createCar(dir));
      }

      // Simulation step
      carsRef.current = tickCars(carsRef.current, dt);

      // Clear Canvas
      ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

      // 1. Terrain
      drawTerrain(ctx);

      // 2. Roads
      drawMainHighway(ctx);
      drawVerticalCrossRoad(ctx);

      // 3. 4-Way Intersections
      // Intersection A: Hub is on North side
      drawFourWayIntersection(ctx, INT_A_X, HWY_Y, "Intersection A", "#38bdf8", tick, "north");
      // Intersection B: Hub is on South side (flipped)
      drawFourWayIntersection(ctx, INT_B_X, HWY_Y, "Intersection B", "#a78bfa", tick, "south");

      // 4. EV Fast-Charging Hubs (opposite sides)
      drawEVChargingHub(ctx, CHARGER_A, "Station A (North)", 120, INT_A_X, "north", tick);
      drawEVChargingHub(ctx, CHARGER_B, "Station B (South)", 580, INT_B_X, "south", tick);

      // 5. Optional Graph Overlays
      if (showDebug) {
        drawDebugGraph(ctx);
      }

      // 6. Cars
      for (const car of carsRef.current) {
        drawCar(ctx, car, carImgRef.current, tick);
      }

      // 7. Heads Up Display & Legend
      drawHUD(ctx, carsRef.current, tick);
      drawLegend(ctx);

      rafRef.current = requestAnimationFrame(render);
    },
    [showDebug]
  );

  useEffect(() => {
    rafRef.current = requestAnimationFrame(render);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [render]);

  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        id="optiq-sim-canvas"
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        className="rounded-xl shadow-2xl border border-slate-700 w-full h-auto max-w-[1400px]"
        style={{ imageRendering: "crisp-edges" }}
      />
      <button
        onClick={() => setShowDebug((v) => !v)}
        className="absolute bottom-3 right-3 px-3 py-1.5 rounded-lg text-xs font-mono
                   bg-slate-800/85 text-slate-300 border border-slate-600
                   hover:bg-slate-700 transition-colors backdrop-blur-sm shadow-md"
      >
        {showDebug ? "Hide Graph" : "Show Graph"}
      </button>
    </div>
  );
}
