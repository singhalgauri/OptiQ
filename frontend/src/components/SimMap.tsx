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
import { SimCar, createCar, tickCars, syncCarsWithAgents, CarDirection } from "@/lib/simulationEngine";
import type { AgentState, StationState } from "@/lib/agentSimTypes";

// ── Simulation constants ───────────────────────────────────────────────────────
const SPAWN_INTERVAL_MS = 2200;
const MAX_CARS = 18;
const CAR_DRAW_SIZE = 44;

// ── Layout constants ───────────────────────────────────────────────────────────
const ROAD_W = 56;

// EV charger bays
const CHARGER_A = [
  { x: 250, y: 120, label: "Bay A1" },
  { x: 300, y: 120, label: "Bay A2" },
  { x: 350, y: 120, label: "Bay A3" },
];

const CHARGER_B = [
  { x: 1050, y: 580, label: "Bay B1" },
  { x: 1100, y: 580, label: "Bay B2" },
  { x: 1150, y: 580, label: "Bay B3" },
];

// ── Drawing primitives ─────────────────────────────────────────────────────────

function asphalt(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 0) {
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

function kerbStripe(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
  ctx.strokeStyle = "#eab308";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

function dashedCentreLine(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) {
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
  const g = ctx.createLinearGradient(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  g.addColorStop(0, "#194a1d");
  g.addColorStop(0.5, "#235824");
  g.addColorStop(1, "#194a1d");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.fillStyle = "rgba(0, 0, 0, 0.04)";
  for (let i = 0; i < 600; i++) {
    ctx.beginPath();
    ctx.arc((i * 137.5) % CANVAS_WIDTH, (i * 83.1) % CANVAS_HEIGHT, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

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
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.fillRect(0, roadTop + 5, CANVAS_WIDTH, roadH + 6);
  asphalt(ctx, 0, roadTop, CANVAS_WIDTH, roadH);
  kerbStripe(ctx, 0, roadTop + 2, CANVAS_WIDTH, roadTop + 2);
  kerbStripe(ctx, 0, roadBottom - 2, CANVAS_WIDTH, roadBottom - 2);
  dashedCentreLine(ctx, 0, HWY_Y, CANVAS_WIDTH, HWY_Y);
  ctx.fillStyle = "rgba(255, 255, 255, 0.15)";
  ctx.font = "bold 15px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let ax = 120; ax < CANVAS_WIDTH; ax += 180) {
    if (Math.abs(ax - INT_A_X) < 70 || Math.abs(ax - INT_B_X) < 70 || Math.abs(ax - DIV_X) < 70) continue;
    ctx.fillText("──►", ax, LANE_TOP);
    ctx.fillText("◄──", ax, LANE_BOT);
  }
}

function drawVerticalCrossRoad(ctx: CanvasRenderingContext2D) {
  const armLeft = DIV_X - ROAD_W;
  const armW = ROAD_W * 2;
  ctx.fillStyle = "rgba(0, 0, 0, 0.28)";
  ctx.fillRect(armLeft + 5, 0, armW + 6, CANVAS_HEIGHT);
  asphalt(ctx, armLeft, 0, armW, CANVAS_HEIGHT);
  kerbStripe(ctx, armLeft + 2, 0, armLeft + 2, CANVAS_HEIGHT);
  kerbStripe(ctx, armLeft + armW - 2, 0, armLeft + armW - 2, CANVAS_HEIGHT);
  dashedCentreLine(ctx, DIV_X, 0, DIV_X, CANVAS_HEIGHT);
  ctx.fillStyle = "rgba(255, 255, 255, 0.14)";
  ctx.font = "bold 14px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let ay = 80; ay < CANVAS_HEIGHT; ay += 160) {
    if (Math.abs(ay - HWY_Y) < 70) continue;
    ctx.fillText("▼", LANE_DIV_SB, ay);
    ctx.fillText("▲", LANE_DIV_NB, ay);
  }
  ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
  ctx.lineWidth = 1.5;
  ctx.strokeRect(armLeft, HWY_Y - ROAD_W, armW, ROAD_W * 2);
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
  const hw = ROAD_W;
  const armL = 190;
  asphalt(ctx, cx - hw, cy - hw - armL, hw * 2, armL);
  asphalt(ctx, cx - hw, cy + hw, hw * 2, armL);
  kerbStripe(ctx, cx - hw + 2, cy - hw - armL, cx - hw + 2, cy - hw);
  kerbStripe(ctx, cx + hw - 2, cy - hw - armL, cx + hw - 2, cy - hw);
  dashedCentreLine(ctx, cx, cy - hw - armL, cx, cy - hw);
  kerbStripe(ctx, cx - hw + 2, cy + hw, cx - hw + 2, cy + hw + armL);
  kerbStripe(ctx, cx + hw - 2, cy + hw, cx + hw - 2, cy + hw + armL);
  dashedCentreLine(ctx, cx, cy + hw, cx, cy + hw + armL);
  asphalt(ctx, cx - hw, cy - hw, hw * 2, hw * 2);
  ctx.fillStyle = "rgba(255, 255, 255, 0.22)";
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(cx - hw - 14, cy - hw + i * 26 + 6, 10, 16);
    ctx.fillRect(cx + hw + 4, cy - hw + i * 26 + 6, 10, 16);
    ctx.fillRect(cx - hw + i * 26 + 6, cy - hw - 14, 16, 10);
    ctx.fillRect(cx - hw + i * 26 + 6, cy + hw + 4, 16, 10);
  }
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
    ctx.fillStyle = "#334155";
    ctx.fillRect(sx - 3, sy - 3, 6, 16);
    ctx.beginPath();
    ctx.arc(sx, sy - 5, 5, 0, Math.PI * 2);
    ctx.fillStyle = col;
    ctx.fill();
    const g = ctx.createRadialGradient(sx, sy - 5, 1, sx, sy - 5, 12);
    g.addColorStop(0, col + "88");
    g.addColorStop(1, col + "00");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(sx, sy - 5, 12, 0, Math.PI * 2);
    ctx.fill();
  }
  const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, hw * 1.5);
  glow.addColorStop(0, accent + "22");
  glow.addColorStop(1, accent + "00");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, hw * 1.5, 0, Math.PI * 2);
  ctx.fill();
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

function drawQueueLane(
  ctx: CanvasRenderingContext2D,
  side: "north" | "south",
  centerX: number,
  tick: number,
  queueCount: number
) {
  ctx.save();
  const laneW = 38;
  const isNorth = side === "north";
  // North queue extends from y=160 down to y=330; South from y=540 up to y=370
  const startY = isNorth ? 158 : 370;
  const endY   = isNorth ? 336 : 542;
  const laneH  = endY - startY;

  // Queue lane asphalt
  ctx.fillStyle = "rgba(35, 35, 38, 0.95)";
  ctx.beginPath();
  ctx.roundRect(centerX - laneW / 2, startY, laneW, laneH, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(250, 204, 21, 0.4)";
  ctx.lineWidth = 1.5;
  ctx.setLineDash([8, 6]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Queue Stalls (5 slots)
  const slotCount = 5;
  const slotH = 36;
  for (let i = 0; i < slotCount; i++) {
    const slotY = isNorth ? 162 + i * 40 : 520 - i * 40;
    const isOccupied = i < queueCount;
    const pulse = 0.5 + 0.5 * Math.sin(tick * 0.005 + i);

    ctx.strokeStyle = isOccupied
      ? `rgba(250, 204, 21, ${0.7 + 0.3 * pulse})`
      : "rgba(148, 163, 184, 0.25)";
    ctx.lineWidth = 1;
    ctx.strokeRect(centerX - 16, slotY - 14, 32, slotH);

    // Slot number
    ctx.fillStyle = isOccupied ? "#facc15" : "rgba(148, 163, 184, 0.4)";
    ctx.font = "bold 8px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(`Q${i + 1}`, centerX, slotY + (isNorth ? -6 : 6));
  }

  // Waiting line indicator sign
  const signY = isNorth ? 342 : 362;
  ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
  ctx.beginPath();
  ctx.roundRect(centerX - 42, signY - 8, 84, 16, 4);
  ctx.fill();
  ctx.strokeStyle = queueCount > 0 ? "rgba(250, 204, 21, 0.7)" : "rgba(148, 163, 184, 0.4)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = queueCount > 0 ? "#facc15" : "#94a3b8";
  ctx.font = "bold 8px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`WAIT QUEUE: ${queueCount}`, centerX, signY);

  ctx.restore();
}

function drawEVChargingHub(
  ctx: CanvasRenderingContext2D,
  chargers: { x: number; y: number; label: string }[],
  hubTitle: string,
  hubY: number,
  centerX: number,
  side: "north" | "south",
  tick: number,
  stationData?: StationState,
  activeAgents?: AgentState[],
  cars?: SimCar[]
) {
  // Count cars in queue and cars charging at this station
  const stKey = side === "north" ? "A" : "B";
  const stationCars = (cars ?? []).filter((c) => c.targetStation === stKey);
  const queueCars = stationCars.filter((c) => c.status === "waiting");
  const chargingCars = stationCars.filter((c) => c.status === "charging");
  const queueCount = queueCars.length;

  // Draw access driveway & physical queue lane
  drawQueueLane(ctx, side, centerX, tick, queueCount);

  const padW = 210;
  const padH = 80;
  const padX = centerX - padW / 2;
  const padY = hubY - padH / 2;

  ctx.fillStyle = "rgba(6, 78, 59, 0.45)";
  ctx.beginPath();
  ctx.roundRect(padX - 4, padY - 4, padW + 8, padH + 8, 12);
  ctx.fill();
  ctx.strokeStyle = "rgba(52, 211, 153, 0.6)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Title header: Shows bays (Max 3) and queue count
  ctx.fillStyle = "rgba(15, 23, 42, 0.95)";
  const headerY = side === "north" ? padY - 20 : padY + padH + 6;
  ctx.beginPath();
  ctx.roundRect(centerX - 95, headerY, 190, 24, 6);
  ctx.fill();
  ctx.strokeStyle = "rgba(52, 211, 153, 0.7)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#34d399";
  ctx.font = "bold 10px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    `⚡ ${hubTitle} [${chargingCars.length}/3 Bays]`,
    centerX,
    headerY + 12
  );


  // Bay occupancy if station data is available
  const stationChargers = stationData?.active_chargers ?? [];
  const reservedSlots = stationData?.reserved_slots ?? [];

  for (let bi = 0; bi < chargers.length; bi++) {
    const c = chargers[bi];
    const chargerAgent = stationChargers[bi];
    const isReserved = reservedSlots[bi] !== undefined;
    const pulse = 0.5 + 0.5 * Math.sin(tick * 0.003 + c.x * 0.05);

    // Color code: green=charging, yellow=reserved, empty=dim
    const bayColor = chargerAgent
      ? `rgba(52, 211, 153, ${0.8 + 0.2 * pulse})`
      : isReserved
      ? `rgba(250, 204, 21, 0.6)`
      : "rgba(16, 185, 129, 0.15)";

    // Bay parking box
    ctx.fillStyle = bayColor;
    ctx.beginPath();
    ctx.roundRect(c.x - 22, c.y - 18, 44, 36, 6);
    ctx.fill();
    ctx.strokeStyle = chargerAgent
      ? "rgba(52, 211, 153, 0.8)"
      : isReserved
      ? "rgba(250, 204, 21, 0.5)"
      : "rgba(52, 211, 153, 0.4)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Charging station pillar
    ctx.fillStyle = "#064e3b";
    ctx.beginPath();
    ctx.roundRect(c.x - 8, c.y - 14, 16, 28, 3);
    ctx.fill();

    // Screen
    ctx.fillStyle = chargerAgent
      ? `hsl(${140 + pulse * 25}, 90%, 55%)`
      : isReserved
      ? `hsl(${45}, 90%, 55%)`
      : "#1e3a2f";
    ctx.beginPath();
    ctx.roundRect(c.x - 5, c.y - 10, 10, 12, 2);
    ctx.fill();

    // Lightning bolt
    ctx.fillStyle = chargerAgent ? "#ffffff" : isReserved ? "#facc15" : "#1e3a2f";
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("⚡", c.x, c.y + 4);

    // Glow halo (only when charging)
    if (chargerAgent) {
      const g = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, 28);
      g.addColorStop(0, `rgba(52, 211, 153, ${0.45 * pulse})`);
      g.addColorStop(1, "rgba(52, 211, 153, 0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, 28, 0, Math.PI * 2);
      ctx.fill();
    }

    // Agent ID label on the bay
    if (chargerAgent) {
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 7px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(chargerAgent.agent_id, c.x, c.y + 20);
      // Power label
      ctx.fillStyle = "#34d399";
      ctx.font = "6px monospace";
      ctx.fillText(`${chargerAgent.allocated_power.toFixed(0)}kW`, c.x, c.y + 29);
    } else if (isReserved) {
      ctx.fillStyle = "#facc15";
      ctx.font = "7px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(reservedSlots[bi], c.x, c.y + 20);
    } else {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "9px monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(c.label, c.x, c.y + 24);
    }
  }

  // Station load bar (if data available)
  if (stationData) {
    const barW = padW - 8;
    const barX = padX + 4;
    const barY = side === "north" ? padY + padH + 2 : padY - 6;
    const loadPct = stationData.load_percentage / 100;
    const loadColor = loadPct > 0.9 ? "#ef4444" : loadPct > 0.6 ? "#facc15" : "#34d399";

    ctx.fillStyle = "rgba(0,0,0,0.4)";
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, 4, 2);
    ctx.fill();

    ctx.fillStyle = loadColor;
    ctx.beginPath();
    ctx.roundRect(barX, barY, Math.max(4, barW * loadPct), 4, 2);
    ctx.fill();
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
  ctx.rotate(car.rotation + Math.PI / 2);

  // Ground shadow
  ctx.save();
  ctx.fillStyle = "rgba(0, 0, 0, 0.4)";
  ctx.beginPath();
  ctx.ellipse(3, 4, 11, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (carImg && carImg.complete && carImg.naturalWidth > 0) {
    ctx.drawImage(carImg, -CAR_DRAW_SIZE / 2, -CAR_DRAW_SIZE / 2, CAR_DRAW_SIZE, CAR_DRAW_SIZE);
    ctx.save();
    ctx.globalCompositeOperation = "source-atop";
    ctx.fillStyle = car.color;
    ctx.globalAlpha = 0.40;
    ctx.fillRect(-CAR_DRAW_SIZE / 2, -CAR_DRAW_SIZE / 2, CAR_DRAW_SIZE, CAR_DRAW_SIZE);
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.drawImage(carImg, -CAR_DRAW_SIZE / 2, -CAR_DRAW_SIZE / 2, CAR_DRAW_SIZE, CAR_DRAW_SIZE);
    ctx.restore();
  } else {
    ctx.fillStyle = car.color;
    ctx.beginPath();
    ctx.roundRect(-10, -18, 20, 36, 5);
    ctx.fill();
    ctx.fillStyle = "rgba(186, 230, 253, 0.8)";
    ctx.beginPath();
    ctx.roundRect(-8, -14, 16, 10, 2);
    ctx.fill();
    ctx.fillStyle = "#fef08a";
    ctx.beginPath();
    ctx.arc(-7, -17, 2, 0, Math.PI * 2);
    ctx.arc(7, -17, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.arc(-7, 17, 2, 0, Math.PI * 2);
    ctx.arc(7, 17, 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // Battery indicator with percentage
  const bW = 22;
  const bH = 4;
  const bY = 20;
  ctx.fillStyle = "rgba(0, 0, 0, 0.85)";
  ctx.beginPath();
  ctx.roundRect(-bW / 2, bY, bW, bH, 1.5);
  ctx.fill();
  const batteryColor =
    car.batteryLevel < 0.20
      ? "#ef4444"
      : car.batteryLevel < 0.40
      ? "#f59e0b"
      : "#34d399";
  ctx.fillStyle = batteryColor;
  ctx.beginPath();
  ctx.roundRect(-bW / 2, bY, bW * Math.max(0.04, car.batteryLevel), bH, 1.5);
  ctx.fill();

  // Battery percentage text (shows depletion while driving!)
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 6.5px monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillText(`${Math.round(car.batteryLevel * 100)}%`, 0, bY + 5);

  // Charging indicator pulse
  if (car.status === "charging") {
    const p = 0.5 + 0.5 * Math.sin(tick * 0.012);
    ctx.fillStyle = `rgba(52, 211, 153, ${p})`;
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("⚡", 0, -22);
  }

  // Waiting indicator
  if (car.status === "waiting") {
    const p = 0.5 + 0.5 * Math.sin(tick * 0.008);
    ctx.fillStyle = `rgba(250, 204, 21, ${p})`;
    ctx.font = "bold 11px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("⏳", 0, -22);
  }

  // Selfish agent indicator
  if (car.isSelfish) {
    ctx.fillStyle = "#f472b6";
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";
    ctx.fillText("⚠", 0, -32);
  }

  ctx.restore();

  // Overhead Agent ID & Status Badge (in world-space)
  if (car.agentId || car.status === "waiting" || car.status === "charging") {
    ctx.save();
    const isWaiting = car.status === "waiting";
    const isCharging = car.status === "charging";

    const badgeW = isWaiting ? 64 : isCharging ? 58 : 36;
    const badgeH = 14;
    const badgeY = car.y - 36;

    ctx.fillStyle = isWaiting
      ? "rgba(40, 30, 10, 0.90)"
      : isCharging
      ? "rgba(6, 40, 25, 0.90)"
      : "rgba(15, 23, 42, 0.85)";
    ctx.beginPath();
    ctx.roundRect(car.x - badgeW / 2, badgeY, badgeW, badgeH, 4);
    ctx.fill();

    ctx.strokeStyle = isWaiting
      ? "rgba(250, 204, 21, 0.8)"
      : isCharging
      ? "rgba(52, 211, 153, 0.8)"
      : "rgba(148, 163, 184, 0.5)";
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = isWaiting
      ? "#facc15"
      : isCharging
      ? "#34d399"
      : "#94a3b8";
    ctx.font = "bold 7px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const label = isWaiting
      ? `${car.agentId ?? "EV"} [Q#${car.queueSlot ?? 1}]`
      : isCharging
      ? `${car.agentId ?? "EV"} ⚡${Math.round(car.batteryLevel * 100)}%`
      : car.agentId ?? "";

    ctx.fillText(label, car.x, badgeY + 7);
    ctx.restore();
  }
}


// ── HUD & Legend ──────────────────────────────────────────────────────────────

function drawHUD(ctx: CanvasRenderingContext2D, cars: SimCar[], tick: number, simTick: number, isConnected: boolean) {
  ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
  ctx.beginPath();
  ctx.roundRect(14, 14, 230, 190, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(56, 189, 248, 0.4)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#38bdf8";
  ctx.font = "bold 12px monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("OptiQ  EV Traffic Sim", 26, 24);

  // Connection status
  ctx.fillStyle = isConnected ? "#34d399" : "#ef4444";
  ctx.font = "9px monospace";
  ctx.fillText(isConnected ? "● Agent Backend: Connected" : "● Agent Backend: Offline", 26, 40);

  const rows = [
    `Active vehicles  : ${cars.length}`,
    `Station A Bays   : ${cars.filter((c) => c.targetStation === "A" && c.status === "charging").length}/3 (Queue: ${cars.filter((c) => c.targetStation === "A" && c.status === "waiting").length})`,
    `Station B Bays   : ${cars.filter((c) => c.targetStation === "B" && c.status === "charging").length}/3 (Queue: ${cars.filter((c) => c.targetStation === "B" && c.status === "waiting").length})`,
    `Total Charging   : ${cars.filter((c) => c.status === "charging").length}`,
    `Total in Queue   : ${cars.filter((c) => c.status === "waiting").length}`,
    `West ──► East    : ${cars.filter((c) => c.direction === "A_to_B").length}`,
    `East ──► West    : ${cars.filter((c) => c.direction === "B_to_A").length}`,
    `Agent Tick       : ${simTick}`,
  ];

  ctx.fillStyle = "#94a3b8";
  ctx.font = "10px monospace";
  rows.forEach((r, i) => ctx.fillText(r, 26, 56 + i * 16));

  const s = Math.floor(tick / 16.67);
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  ctx.fillStyle = "#e2e8f0";
  ctx.font = "bold 10px monospace";
  ctx.fillText(`Sim timer : ${mm}:${ss}`, 26, 166);
}

function drawLegend(ctx: CanvasRenderingContext2D) {
  const lx = CANVAS_WIDTH - 176;
  const ly = 14;
  ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
  ctx.beginPath();
  ctx.roundRect(lx, ly, 162, 130, 10);
  ctx.fill();
  ctx.strokeStyle = "rgba(167, 139, 250, 0.4)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = "#a78bfa";
  ctx.font = "bold 10px monospace";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText("Agent Status", lx + 12, ly + 10);
  const items = [
    { col: "#34d399", txt: "Charging ⚡" },
    { col: "#facc15", txt: "Waiting ⏳" },
    { col: "#38bdf8", txt: "En Route →" },
    { col: "#ef4444", txt: "Critical Battery" },
    { col: "#f472b6", txt: "Selfish Agent ⚠" },
    { col: "#a78bfa", txt: "Completed ✓" },
  ];
  items.forEach(({ col, txt }, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(lx + 20, ly + 32 + i * 17, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "9px sans-serif";
    ctx.fillText(txt, lx + 32, ly + 27 + i * 17);
  });
}

function drawDebugGraph(ctx: CanvasRenderingContext2D) {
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

interface SimMapProps {
  showGraph?: boolean;
  activeAgents?: AgentState[];
  completedAgents?: AgentState[];
  stations?: StationState[];
  simTick?: number;
  isConnected?: boolean;
}

export default function SimMap({
  showGraph = false,
  activeAgents = [],
  completedAgents = [],
  stations = [],
  simTick = 0,
  isConnected = false,
}: SimMapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const carsRef = useRef<SimCar[]>([]);
  const tickRef = useRef(0);
  const lastTsRef = useRef<number | null>(null);
  const spawnTimerRef = useRef(0);
  const carImgRef = useRef<HTMLImageElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [showDebug, setShowDebug] = useState(showGraph);

  // Previous agents for sync
  const prevAgentsRef = useRef<AgentState[]>([]);

  // Preload car sprite
  useEffect(() => {
    const img = new Image();
    img.src = "/car_sprite.png";
    img.onload = () => { carImgRef.current = img; };
  }, []);

  // Sync cars with Python agent data whenever it changes
  useEffect(() => {
    if (activeAgents.length > 0 || completedAgents.length > 0) {
      carsRef.current = syncCarsWithAgents(
        carsRef.current,
        activeAgents,
        completedAgents
      );
      prevAgentsRef.current = activeAgents;
    }
  }, [activeAgents, completedAgents]);

  // Station lookup by ID for canvas drawing
  const stationA = stations.find((s) => s.station_id === "CS_01");
  const stationB = stations.find((s) => s.station_id === "CS_02");
  const stationARef = useRef(stationA);
  const stationBRef = useRef(stationB);
  stationARef.current = stationA;
  stationBRef.current = stationB;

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

      // Spawn ambient cars (only when Python agents haven't filled the road)
      spawnTimerRef.current += dt;
      if (spawnTimerRef.current > SPAWN_INTERVAL_MS && carsRef.current.length < MAX_CARS) {
        spawnTimerRef.current = 0;
        const rand = Math.random();
        const dir: CarDirection =
          rand < 0.4 ? "A_to_B" : rand < 0.8 ? "B_to_A" : rand < 0.9 ? "N_to_S" : "S_to_N";
        carsRef.current.push(createCar(dir));
      }

      carsRef.current = tickCars(carsRef.current, dt);

      // Draw
      ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      drawTerrain(ctx);
      drawMainHighway(ctx);
      drawVerticalCrossRoad(ctx);
      drawFourWayIntersection(ctx, INT_A_X, HWY_Y, "Intersection A", "#38bdf8", tick, "north");
      drawFourWayIntersection(ctx, INT_B_X, HWY_Y, "Intersection B", "#a78bfa", tick, "south");
      drawEVChargingHub(ctx, CHARGER_A, "Station A (CS_01)", 120, INT_A_X, "north", tick, stationARef.current, activeAgents, carsRef.current);
      drawEVChargingHub(ctx, CHARGER_B, "Station B (CS_02)", 580, INT_B_X, "south", tick, stationBRef.current, activeAgents, carsRef.current);
      if (showDebug) drawDebugGraph(ctx);
      for (const car of carsRef.current) drawCar(ctx, car, carImgRef.current, tick);
      drawHUD(ctx, carsRef.current, tick, simTick, isConnected);
      drawLegend(ctx);

      rafRef.current = requestAnimationFrame(render);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [showDebug, simTick, isConnected]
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
