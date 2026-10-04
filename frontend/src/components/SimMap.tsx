"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  ROAD_NODES,
  ROAD_EDGES,
} from "@/lib/roadGraph";
import { SimCar, createCar, tickCars } from "@/lib/simulationEngine";

// ── Simulation constants ───────────────────────────────────────────────────────
const SPAWN_INTERVAL_MS = 2000;
const MAX_CARS = 14;
const CAR_W = 20;
const CAR_H = 36;

// ── Layout constants ───────────────────────────────────────────────────────────
// Main east-west highway corridor
const HWY_Y      = 350;   // centre-line of the 2-lane highway
const LANE_HALF  = 28;    // half-width of one lane  (top lane: HWY_Y - LANE_HALF, bottom: HWY_Y + LANE_HALF)
const ROAD_W     = 60;    // total half-width of the road (each direction)

// Left 4-way intersection centre
const INT_A_X = 300;
const INT_A_Y = HWY_Y;

// Right 4-way intersection centre
const INT_B_X = 1100;
const INT_B_Y = HWY_Y;

// Vertical divider road (centre)
const DIV_X   = 700;

// Arm widths for intersections / divider
const ARM_W   = 60;   // width of each arm (matches highway)
const ARM_LEN = 200;  // how far north/south the arms extend

// EV charger bays (north of each intersection)
const CHARGER_A = [
  { x: INT_A_X - 60, y: INT_A_Y - ARM_LEN - 60 },
  { x: INT_A_X,      y: INT_A_Y - ARM_LEN - 60 },
  { x: INT_A_X + 60, y: INT_A_Y - ARM_LEN - 60 },
];
const CHARGER_B = [
  { x: INT_B_X - 60, y: INT_B_Y - ARM_LEN - 60 },
  { x: INT_B_X,      y: INT_B_Y - ARM_LEN - 60 },
  { x: INT_B_X + 60, y: INT_B_Y - ARM_LEN - 60 },
];

// ── Helpers ───────────────────────────────────────────────────────────────────

function asphalt(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 0) {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, "#404040");
  g.addColorStop(0.5, "#2e2e2e");
  g.addColorStop(1, "#404040");
  ctx.fillStyle = g;
  if (r) {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }
}

function kerbStripe(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.strokeStyle = "#e8c840";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

function dashedCentreLine(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.save();
  ctx.strokeStyle = "rgba(255,255,255,0.55)";
  ctx.lineWidth = 2.5;
  ctx.setLineDash([22, 14]);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

// ── Scene draw functions ───────────────────────────────────────────────────────

function drawTerrain(ctx: CanvasRenderingContext2D) {
  const g = ctx.createLinearGradient(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  g.addColorStop(0,   "#2a6b1a");
  g.addColorStop(0.5, "#357520");
  g.addColorStop(1,   "#2a6b1a");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  // texture
  ctx.fillStyle = "rgba(0,0,0,0.03)";
  for (let i = 0; i < 500; i++) {
    ctx.beginPath();
    ctx.arc((i * 131.7) % CANVAS_WIDTH, (i * 79.3) % CANVAS_HEIGHT, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawMainHighway(ctx: CanvasRenderingContext2D) {
  const roadTop    = HWY_Y - ROAD_W;
  const roadBottom = HWY_Y + ROAD_W;
  const roadH      = roadBottom - roadTop;

  // Shadow
  ctx.fillStyle = "rgba(0,0,0,0.28)";
  ctx.fillRect(INT_A_X, roadTop + 5, INT_B_X - INT_A_X, roadH + 4);

  // Asphalt
  asphalt(ctx, INT_A_X, roadTop, INT_B_X - INT_A_X, roadH);

  // Kerb lines
  kerbStripe(ctx, INT_A_X, roadTop + 2,  INT_B_X, roadTop + 2);
  kerbStripe(ctx, INT_A_X, roadBottom - 2, INT_B_X, roadBottom - 2);

  // Centre dashed line
  dashedCentreLine(ctx, INT_A_X, HWY_Y, INT_B_X, HWY_Y);

  // Direction arrows on each lane
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  ctx.font = "bold 15px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let ax = INT_A_X + 100; ax < INT_B_X - 80; ax += 140) {
    // Top lane → A to B
    ctx.save(); ctx.translate(ax, HWY_Y - LANE_HALF);
    ctx.fillText("→", 0, 0); ctx.restore();
    // Bottom lane → B to A
    ctx.save(); ctx.translate(ax, HWY_Y + LANE_HALF);
    ctx.scale(-1, 1); ctx.fillText("→", 0, 0); ctx.restore();
  }
}

function drawVerticalDivider(ctx: CanvasRenderingContext2D) {
  const roadTop    = HWY_Y - ROAD_W;
  const roadBottom = HWY_Y + ROAD_W;

  // North arm (upward from highway)
  const northArmTop    = roadTop - ARM_LEN;
  const northArmBottom = roadTop;
  // South arm (downward from highway)
  const southArmTop    = roadBottom;
  const southArmBottom = roadBottom + ARM_LEN;

  const armLeft  = DIV_X - ARM_W / 2;

  // Shadows
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(armLeft + 4, northArmTop, ARM_W, northArmBottom - northArmTop);
  ctx.fillRect(armLeft + 4, southArmTop, ARM_W, southArmBottom - southArmTop);

  // North arm asphalt
  asphalt(ctx, armLeft, northArmTop, ARM_W, northArmBottom - northArmTop);
  // South arm asphalt
  asphalt(ctx, armLeft, southArmTop, ARM_W, southArmBottom - southArmTop);

  // Intersection box (cover the highway segment)
  asphalt(ctx, armLeft, roadTop, ARM_W, roadBottom - roadTop);

  // Kerb lines on arms
  kerbStripe(ctx, armLeft + 2, northArmTop, armLeft + 2, northArmBottom);
  kerbStripe(ctx, armLeft + ARM_W - 2, northArmTop, armLeft + ARM_W - 2, northArmBottom);
  kerbStripe(ctx, armLeft + 2, southArmTop, armLeft + 2, southArmBottom);
  kerbStripe(ctx, armLeft + ARM_W - 2, southArmTop, armLeft + ARM_W - 2, southArmBottom);

  // Centre dashed lines on arms
  dashedCentreLine(ctx, DIV_X, northArmTop, DIV_X, northArmBottom);
  dashedCentreLine(ctx, DIV_X, southArmTop, DIV_X, southArmBottom);

  // Intersection box cross-lines
  ctx.strokeStyle = "rgba(255,255,255,0.08)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(armLeft, HWY_Y); ctx.lineTo(armLeft + ARM_W, HWY_Y);
  ctx.stroke();

  // Label
  ctx.fillStyle = "rgba(255,255,255,0.4)";
  ctx.font = "bold 9px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText("CROSS", DIV_X, southArmBottom + 6);
}

function drawFourWayIntersection(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  label: string,
  accent: string,
  tick: number
) {
  const hw   = ROAD_W;       // half-width of road (same as highway)
  const armL = ARM_LEN;

  // ── Road arms ────────────────────────────────────────────────────
  // East / West arms (connect to or from highway)
  const eastEnd = cx + armL;
  const westEnd = cx - armL;

  // West arm shadow + road
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(westEnd, cy - hw + 4, armL, hw * 2);
  asphalt(ctx, westEnd, cy - hw, armL, hw * 2);

  // East arm shadow + road
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(cx, cy - hw + 4, armL, hw * 2);
  asphalt(ctx, cx, cy - hw, armL, hw * 2);

  // North arm
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(cx - hw / 2 + 4, cy - hw - armL, hw, armL);
  asphalt(ctx, cx - hw / 2, cy - hw, hw, armL);

  // South arm
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.fillRect(cx - hw / 2 + 4, cy + hw + 4, hw, armL);
  asphalt(ctx, cx - hw / 2, cy + hw, hw, armL);

  // ── Intersection box ─────────────────────────────────────────────
  asphalt(ctx, cx - hw, cy - hw, hw * 2, hw * 2);

  // Crosswalk markings
  ctx.fillStyle = "rgba(255,255,255,0.15)";
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(cx - hw + 4, cy - hw + i * 18 + 8, 14, 10);           // west
    ctx.fillRect(cx + hw - 18, cy - hw + i * 18 + 8, 14, 10);          // east
    ctx.fillRect(cx - hw + i * 18 + 8, cy - hw + 4, 10, 14);           // north
    ctx.fillRect(cx - hw + i * 18 + 8, cy + hw - 18, 10, 14);          // south
  }

  // Kerb outlines
  kerbStripe(ctx, westEnd, cy - hw + 2, cx - hw, cy - hw + 2);
  kerbStripe(ctx, westEnd, cy + hw - 2, cx - hw, cy + hw - 2);
  kerbStripe(ctx, cx + hw, cy - hw + 2, eastEnd, cy - hw + 2);
  kerbStripe(ctx, cx + hw, cy + hw - 2, eastEnd, cy + hw - 2);

  // Centre dashes on arms
  dashedCentreLine(ctx, westEnd, cy, cx - hw, cy);
  dashedCentreLine(ctx, cx + hw, cy, eastEnd, cy);
  dashedCentreLine(ctx, cx, cy - hw, cx, cy - hw - armL);
  dashedCentreLine(ctx, cx, cy + hw, cx, cy + hw + armL);

  // ── Traffic signals (simple coloured circles) ─────────────────────
  const sigPulse = 0.5 + 0.5 * Math.sin(tick * 0.002);
  const sigColor = sigPulse > 0.5 ? "#22c55e" : "#ef4444";
  const sigPositions = [
    { sx: cx - hw - 8, sy: cy - hw - 8 },
    { sx: cx + hw + 8, sy: cy - hw - 8 },
    { sx: cx - hw - 8, sy: cy + hw + 8 },
    { sx: cx + hw + 8, sy: cy + hw + 8 },
  ];
  for (const { sx, sy } of sigPositions) {
    // pole
    ctx.fillStyle = "#444";
    ctx.fillRect(sx - 2, sy - 2, 4, 14);
    // light
    ctx.beginPath();
    ctx.arc(sx, sy - 4, 5, 0, Math.PI * 2);
    ctx.fillStyle = sigColor;
    ctx.fill();
    // glow
    const g = ctx.createRadialGradient(sx, sy - 4, 0, sx, sy - 4, 12);
    g.addColorStop(0, sigColor + "55");
    g.addColorStop(1, sigColor + "00");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(sx, sy - 4, 12, 0, Math.PI * 2); ctx.fill();
  }

  // ── Accent glow ring ──────────────────────────────────────────────
  const glowPulse = 0.3 + 0.2 * Math.sin(tick * 0.0015);
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, hw * 1.8);
  glow.addColorStop(0, accent + Math.round(glowPulse * 255).toString(16).padStart(2, "0"));
  glow.addColorStop(1, accent + "00");
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(cx, cy, hw * 1.8, 0, Math.PI * 2); ctx.fill();

  // ── Label ─────────────────────────────────────────────────────────
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  ctx.beginPath(); ctx.roundRect(cx - 56, cy - hw - armL - 28, 112, 22, 5); ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = "bold 11px 'Geist', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, cx, cy - hw - armL - 17);
}

function drawEVChargers(
  ctx: CanvasRenderingContext2D,
  chargers: { x: number; y: number }[],
  tick: number
) {
  for (const c of chargers) {
    const pulse = 0.5 + 0.5 * Math.sin(tick * 0.003 + c.x * 0.08);

    // Pad
    ctx.fillStyle = `rgba(52,211,153,${0.12 + pulse * 0.1})`;
    ctx.beginPath(); ctx.roundRect(c.x - 22, c.y - 14, 44, 28, 5); ctx.fill();

    // Post
    ctx.fillStyle = "#1e3a2e";
    ctx.beginPath(); ctx.roundRect(c.x - 9, c.y - 20, 18, 40, 4); ctx.fill();

    // Screen glow
    ctx.fillStyle = `hsl(${150 + pulse * 30}, 80%, ${55 + pulse * 15}%)`;
    ctx.beginPath(); ctx.roundRect(c.x - 6, c.y - 14, 12, 16, 2); ctx.fill();

    // Lightning icon
    ctx.fillStyle = "#fff";
    ctx.font = "bold 12px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("⚡", c.x, c.y);

    // Halo
    const g = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, 26);
    g.addColorStop(0, `rgba(52,211,153,${0.45 * pulse})`);
    g.addColorStop(1, "rgba(52,211,153,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(c.x, c.y, 26, 0, Math.PI * 2); ctx.fill();
  }
}

function drawCar(
  ctx: CanvasRenderingContext2D,
  car: SimCar,
  carImg: HTMLImageElement | null,
  tick: number
) {
  ctx.save();
  ctx.translate(car.x, car.y);
  ctx.rotate(car.rotation);

  // Shadow on road
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.beginPath();
  ctx.ellipse(3, 4, CAR_W * 0.6, CAR_H * 0.4, 0, 0, Math.PI * 2);
  ctx.fill();

  if (carImg) {
    // Remove white background via multiply blend:
    // draw car first normally, then multiply with car colour
    ctx.save();
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(carImg, -CAR_W / 2, -CAR_H / 2, CAR_W, CAR_H);
    ctx.restore();

    // Colour tint overlay using screen blend
    ctx.save();
    ctx.globalCompositeOperation = "screen";
    ctx.fillStyle = car.color + "66";
    ctx.fillRect(-CAR_W / 2, -CAR_H / 2, CAR_W, CAR_H);
    ctx.restore();

    // Draw car normally (on top to show detail)
    ctx.drawImage(carImg, -CAR_W / 2, -CAR_H / 2, CAR_W, CAR_H);
  } else {
    // Fallback canvas car shape
    ctx.fillStyle = car.color;
    ctx.beginPath(); ctx.roundRect(-CAR_W / 2, -CAR_H / 2, CAR_W, CAR_H, 5); ctx.fill();
    ctx.fillStyle = "rgba(140,220,255,0.5)";
    ctx.beginPath(); ctx.roundRect(-CAR_W / 2 + 2, -CAR_H / 2 + 3, CAR_W - 4, 9, 2); ctx.fill();
    ctx.fillStyle = "#fff8aa";
    ctx.beginPath();
    ctx.arc(-CAR_W / 2 + 3, -CAR_H / 2 + 2, 2.5, 0, Math.PI * 2);
    ctx.arc(CAR_W / 2 - 3,  -CAR_H / 2 + 2, 2.5, 0, Math.PI * 2);
    ctx.fill();
    // Tail lights
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(-CAR_W / 2 + 3, CAR_H / 2 - 3, 2.5, 0, Math.PI * 2);
    ctx.arc(CAR_W / 2 - 3,  CAR_H / 2 - 3, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Battery strip
  const bW = CAR_W - 4, bH = 3, bY = CAR_H / 2 + 4;
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  ctx.beginPath(); ctx.roundRect(-bW / 2, bY, bW, bH, 1); ctx.fill();
  ctx.fillStyle = car.batteryLevel < 0.2 ? "#ef4444" : car.batteryLevel < 0.5 ? "#facc15" : "#34d399";
  ctx.beginPath(); ctx.roundRect(-bW / 2, bY, bW * car.batteryLevel, bH, 1); ctx.fill();

  // Charging pulse
  if (car.status === "charging") {
    const p = 0.5 + 0.5 * Math.sin(tick * 0.012);
    ctx.fillStyle = `rgba(52,211,153,${p})`;
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("⚡", 0, -CAR_H / 2 - 3);
  }

  ctx.restore();
}

function drawHUD(ctx: CanvasRenderingContext2D, cars: SimCar[], tick: number) {
  ctx.fillStyle = "rgba(8,12,28,0.84)";
  ctx.beginPath(); ctx.roundRect(14, 14, 210, 128, 10); ctx.fill();
  ctx.strokeStyle = "rgba(56,189,248,0.35)";
  ctx.lineWidth = 1; ctx.stroke();

  ctx.fillStyle = "#38bdf8";
  ctx.font = "bold 12px monospace";
  ctx.textAlign = "left"; ctx.textBaseline = "top";
  ctx.fillText("OptiQ  EV Simulation", 26, 24);

  const rows = [
    `Active vehicles : ${cars.length}`,
    `Charging        : ${cars.filter(c => c.status === "charging").length}`,
    `A  ──►  B       : ${cars.filter(c => c.direction === "A_to_B").length}`,
    `B  ──►  A       : ${cars.filter(c => c.direction === "B_to_A").length}`,
  ];
  ctx.fillStyle = "#94a3b8";
  ctx.font = "10px monospace";
  rows.forEach((r, i) => ctx.fillText(r, 26, 44 + i * 16));

  const s = Math.floor(tick / 16.67);
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "bold 10px monospace";
  ctx.fillText(`Sim time : ${mm}:${ss}`, 26, 114);
}

function drawLegend(ctx: CanvasRenderingContext2D) {
  const lx = CANVAS_WIDTH - 168, ly = 14;
  ctx.fillStyle = "rgba(8,12,28,0.84)";
  ctx.beginPath(); ctx.roundRect(lx, ly, 154, 96, 10); ctx.fill();
  ctx.strokeStyle = "rgba(167,139,250,0.35)";
  ctx.lineWidth = 1; ctx.stroke();

  ctx.fillStyle = "#a78bfa";
  ctx.font = "bold 10px monospace"; ctx.textAlign = "left"; ctx.textBaseline = "top";
  ctx.fillText("Legend", lx + 12, ly + 10);

  const items = [
    { col: "#34d399", txt: "Charging ⚡" },
    { col: "#38bdf8", txt: "En route  →" },
    { col: "#facc15", txt: "Low battery" },
    { col: "#ef4444", txt: "Critical  🔴" },
  ];
  items.forEach(({ col, txt }, i) => {
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(lx + 20, ly + 30 + i * 18, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#cbd5e1"; ctx.font = "9px sans-serif";
    ctx.fillText(txt, lx + 32, ly + 25 + i * 18);
  });
}

function drawDebugGraph(ctx: CanvasRenderingContext2D) {
  ROAD_EDGES.forEach(e => {
    const a = ROAD_NODES.find(n => n.id === e.from)!;
    const b = ROAD_NODES.find(n => n.id === e.to)!;
    ctx.strokeStyle = e.roadType === "highway" ? "rgba(251,191,36,0.5)" : "rgba(100,120,255,0.4)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.setLineDash([]);
  });
  const typeColor: Record<string, string> = {
    town_square: "#38bdf8", road_intersection: "#f59e0b", tollbooth: "#ef4444",
    charging_station: "#34d399", road_waypoint: "#8b5cf6", spawn: "#fb923c",
  };
  ROAD_NODES.forEach(n => {
    ctx.fillStyle = typeColor[n.type] ?? "#fff";
    ctx.beginPath(); ctx.arc(n.x, n.y, 6, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#000"; ctx.lineWidth = 1; ctx.stroke();
    if (n.label) {
      ctx.fillStyle = "#ffffffcc"; ctx.font = "7px sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "bottom";
      ctx.fillText(n.id, n.x, n.y - 8);
    }
  });
}

// ── Main component ─────────────────────────────────────────────────────────────

export default function SimMap({ showGraph = false }: { showGraph?: boolean }) {
  const canvasRef      = useRef<HTMLCanvasElement>(null);
  const carsRef        = useRef<SimCar[]>([]);
  const tickRef        = useRef(0);
  const lastTsRef      = useRef<number | null>(null);
  const spawnTimerRef  = useRef(0);
  const carImgRef      = useRef<HTMLImageElement | null>(null);
  const rafRef         = useRef<number | null>(null);
  const [showDebug, setShowDebug] = useState(showGraph);

  // Preload car sprite
  useEffect(() => {
    const img = new Image();
    img.src = "/car_sprite.jpg";
    img.onload = () => { carImgRef.current = img; };
  }, []);

  const render = useCallback((ts: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dt = Math.min(lastTsRef.current ? ts - lastTsRef.current : 16, 100);
    lastTsRef.current = ts;
    tickRef.current += dt;
    const tick = tickRef.current;

    // Spawn
    spawnTimerRef.current += dt;
    if (spawnTimerRef.current > SPAWN_INTERVAL_MS && carsRef.current.length < MAX_CARS) {
      spawnTimerRef.current = 0;
      carsRef.current.push(createCar(Math.random() < 0.5 ? "A_to_B" : "B_to_A"));
    }

    // Simulate
    carsRef.current = tickCars(carsRef.current, dt);

    // ── Render ──────────────────────────────────────────────────────────
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    drawTerrain(ctx);
    drawMainHighway(ctx);                // east-west highway between intersections
    drawVerticalDivider(ctx);            // vertical cross-road at centre
    drawFourWayIntersection(ctx, INT_A_X, INT_A_Y, "Intersection A", "#38bdf8", tick);
    drawFourWayIntersection(ctx, INT_B_X, INT_B_Y, "Intersection B", "#a78bfa", tick);
    drawEVChargers(ctx, CHARGER_A, tick);
    drawEVChargers(ctx, CHARGER_B, tick);

    if (showDebug) drawDebugGraph(ctx);

    for (const car of carsRef.current) drawCar(ctx, car, carImgRef.current, tick);

    drawHUD(ctx, carsRef.current, tick);
    drawLegend(ctx);

    rafRef.current = requestAnimationFrame(render);
  }, [showDebug]);

  useEffect(() => {
    rafRef.current = requestAnimationFrame(render);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [render]);

  return (
    <div className="relative">
      <canvas
        ref={canvasRef}
        id="optiq-sim-canvas"
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        className="rounded-xl shadow-2xl border border-slate-700"
        style={{ imageRendering: "crisp-edges" }}
      />
      <button
        onClick={() => setShowDebug(v => !v)}
        className="absolute bottom-3 right-3 px-3 py-1.5 rounded-lg text-xs font-mono
                   bg-slate-800/80 text-slate-300 border border-slate-600
                   hover:bg-slate-700 transition-colors backdrop-blur-sm"
      >
        {showDebug ? "Hide" : "Show"} Graph
      </button>
    </div>
  );
}
