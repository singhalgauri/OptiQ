/**
 * simulationEngine.ts
 * Manages EV car agents STRICTLY on the pre-set road graph network.
 * Cars never deviate from their waypoint routes.
 *
 * Enforces:
 * 1. Strict traversal along road edges only.
 * 2. Maximum 3 cars charging simultaneously per station.
 * 3. Approaching cars stop and wait in a line along the access road when bays are full.
 * 4. Cars stay in the bay until fully charged (target SoC ~85–100%).
 * 5. Battery reserves deplete progressively whilst travelling along road segments.
 */

import {
  ROUTE_A_TO_B,
  ROUTE_B_TO_A,
  ROUTE_N_TO_S,
  ROUTE_S_TO_N,
  nodeMap,
  type RoadNode,
  ROAD_NODES,
} from "./roadGraph";
import type { AgentState } from "./agentSimTypes";

export type CarStatus =
  | "en_route"
  | "waiting"
  | "charging"
  | "completed"
  | "diverted"
  | "no_show";

export type CarDirection = "A_to_B" | "B_to_A" | "N_to_S" | "S_to_N";

export interface SimCar {
  id: string;
  agentId: string | null;
  direction: CarDirection;
  route: string[];
  segmentIndex: number;
  segmentProgress: number; // 0.0 to 1.0 along route[segmentIndex] -> route[segmentIndex + 1]
  x: number;
  y: number;
  rotation: number;
  status: CarStatus;
  batteryLevel: number;
  targetSoC: number;
  urgencyScore: number;
  reputation: number;
  color: string;
  willCharge: boolean;
  targetStation: "A" | "B" | null;
  allocatedPower: number;
  isSelfish: boolean;
  seekTicks: number;

  // Station & Queue management
  bayNodeId: string | null;
  queueSlot: number | null; // 1, 2, 3...
  isStoppedInQueue: boolean;
  hasCharged: boolean;
}

// Agent color palette based on battery state
export const URGENCY_COLORS = {
  critical: "#ef4444", // < 20%
  low: "#f59e0b",      // 20–40%
  medium: "#38bdf8",   // 40–70%
  high: "#34d399",     // > 70%
};

export function agentColor(batteryLevel: number, isSelfish: boolean): string {
  if (isSelfish) return "#f472b6"; // pink for selfish
  if (batteryLevel < 0.20) return URGENCY_COLORS.critical;
  if (batteryLevel < 0.40) return URGENCY_COLORS.low;
  if (batteryLevel < 0.70) return URGENCY_COLORS.medium;
  return URGENCY_COLORS.high;
}

let carCounter = 0;

// Speeds (px/ms)
const HIGHWAY_SPEED = 0.13;
const INTERNAL_SPEED = 0.06;

function getSpeed(fromId: string, toId: string): number {
  if (fromId.includes("charger") || toId.includes("charger")) return INTERNAL_SPEED;
  return HIGHWAY_SPEED;
}

function initialRotation(dir: CarDirection): number {
  switch (dir) {
    case "A_to_B": return 0;
    case "B_to_A": return Math.PI;
    case "N_to_S": return Math.PI / 2;
    case "S_to_N": return -Math.PI / 2;
  }
}

// ── Pre-set charging routes that strictly follow road nodes ────────────────────

const BAY_NODES_A = ["charger_a1", "charger_a2", "charger_a3"];
const BAY_NODES_B = ["charger_b1", "charger_b2", "charger_b3"];

function buildRoute(
  direction: CarDirection,
  targetStation: "A" | "B" | null,
  bayNodeId: string | null
): string[] {
  if (!targetStation || !bayNodeId) {
    if (direction === "A_to_B") return [...ROUTE_A_TO_B];
    if (direction === "B_to_A") return [...ROUTE_B_TO_A];
    if (direction === "N_to_S") return [...ROUTE_N_TO_S];
    return [...ROUTE_S_TO_N];
  }

  if (targetStation === "A") {
    if (direction === "A_to_B") {
      return [
        "spawn_west",
        "int_a_in_top",
        "int_a_top",
        bayNodeId,
        "int_a_out_top",
        "wp_mid_top_1",
        "cross_top_sb",
        "cross_top_nb",
        "wp_mid_top_2",
        "int_b_in_top",
        "int_b_top",
        "int_b_out_top",
        "exit_east",
      ];
    } else {
      return [
        "spawn_east",
        "int_b_in_bot",
        "int_b_bot",
        "int_b_out_bot",
        "wp_mid_bot_2",
        "cross_bot_nb",
        "cross_bot_sb",
        "wp_mid_bot_1",
        "int_a_in_bot",
        "int_a_bot",
        bayNodeId,
        "int_a_out_bot",
        "exit_west",
      ];
    }
  } else {
    // Station B
    if (direction === "A_to_B") {
      return [
        "spawn_west",
        "int_a_in_top",
        "int_a_top",
        "int_a_out_top",
        "wp_mid_top_1",
        "cross_top_sb",
        "cross_top_nb",
        "wp_mid_top_2",
        "int_b_in_top",
        "int_b_top",
        bayNodeId,
        "int_b_out_top",
        "exit_east",
      ];
    } else {
      return [
        "spawn_east",
        "int_b_in_bot",
        "int_b_bot",
        bayNodeId,
        "int_b_out_bot",
        "wp_mid_bot_2",
        "cross_bot_nb",
        "cross_bot_sb",
        "wp_mid_bot_1",
        "int_a_in_bot",
        "int_a_bot",
        "int_a_out_bot",
        "exit_west",
      ];
    }
  }
}

/**
 * Creates an EV agent car or ambient traffic car with strict road routing.
 */
export function createCar(direction: CarDirection, agentData?: AgentState): SimCar {
  const id = `car_${++carCounter}`;

  let targetStation: "A" | "B" | null = null;
  let bayNodeId: string | null = null;
  let willCharge = false;

  if (agentData) {
    willCharge = true;
    if (agentData.station_id === "CS_01" || agentData.station_id?.endsWith("01")) {
      targetStation = "A";
      // Pick one of the 3 bays deterministically or by hash
      const bayIdx = (carCounter % 3);
      bayNodeId = BAY_NODES_A[bayIdx];
    } else {
      targetStation = "B";
      const bayIdx = (carCounter % 3);
      bayNodeId = BAY_NODES_B[bayIdx];
    }
  }

  const route = buildRoute(direction, targetStation, bayNodeId);
  const startNode = nodeMap.get(route[0]);
  const startX = startNode ? startNode.x : 0;
  const startY = startNode ? startNode.y : 0;

  const battery = agentData
    ? agentData.battery_level
    : 0.50 + Math.random() * 0.40;
  const reputation = agentData ? agentData.reputation : 0.8;
  const urgency = agentData ? agentData.urgency_score : 0.5 * (1 - battery);

  return {
    id,
    agentId: agentData?.agent_id ?? null,
    direction,
    route,
    segmentIndex: 0,
    segmentProgress: 0,
    x: startX,
    y: startY,
    rotation: initialRotation(direction),
    status: (agentData?.status as CarStatus) ?? "en_route",
    batteryLevel: battery,
    targetSoC: 0.85,
    urgencyScore: urgency,
    reputation,
    color: agentData ? agentColor(battery, agentData.selfish) : "#94a3b8",
    willCharge,
    targetStation,
    allocatedPower: agentData?.allocated_power ?? 0,
    isSelfish: agentData?.selfish ?? false,
    seekTicks: agentData?.seek_ticks ?? 0,
    bayNodeId,
    queueSlot: null,
    isStoppedInQueue: false,
    hasCharged: false,
  };
}

/**
 * Synchronize frontend cars with Python backend agent state updates.
 */
export function syncCarsWithAgents(
  cars: SimCar[],
  activeAgents: AgentState[],
  completedAgents: AgentState[]
): SimCar[] {
  const agentMap = new Map<string, AgentState>();
  for (const ag of activeAgents) agentMap.set(ag.agent_id, ag);
  for (const ag of completedAgents) agentMap.set(ag.agent_id, ag);

  for (const car of cars) {
    if (car.agentId && agentMap.has(car.agentId)) {
      const ag = agentMap.get(car.agentId)!;
      // Sync battery if en route
      if (car.status !== "charging") {
        car.batteryLevel = ag.battery_level;
      }
      car.urgencyScore = ag.urgency_score;
      car.reputation = ag.reputation;
      car.allocatedPower = ag.allocated_power;
      car.seekTicks = ag.seek_ticks;
      car.color = agentColor(car.batteryLevel, ag.selfish);

      if (ag.status === "completed") {
        car.hasCharged = true;
      }
    }
  }

  // Spawn new agents that aren't on the road yet
  const existingAgentIds = new Set(cars.map((c) => c.agentId).filter(Boolean));
  for (const ag of activeAgents) {
    if (!existingAgentIds.has(ag.agent_id)) {
      const isStationA = ag.station_id === "CS_01" || ag.station_id?.endsWith("01");
      // Choose direction so car travels toward the intersection
      const dir: CarDirection = isStationA
        ? Math.random() < 0.6 ? "A_to_B" : "B_to_A"
        : Math.random() < 0.6 ? "B_to_A" : "A_to_B";
      cars.push(createCar(dir, ag));
    }
  }

  return cars;
}

/**
 * Tick cars strictly along their road routes.
 */
export function tickCars(cars: SimCar[], dt: number): SimCar[] {
  // Compute how many cars are currently charging at Station A and B
  const chargingAtA = cars.filter((c) => c.targetStation === "A" && c.status === "charging");
  const chargingAtB = cars.filter((c) => c.targetStation === "B" && c.status === "charging");

  // Track queue order of cars approaching each station
  const queueA = cars.filter(
    (c) =>
      c.targetStation === "A" &&
      c.willCharge &&
      !c.hasCharged &&
      c.status !== "charging" &&
      c.route[c.segmentIndex + 1]?.includes("charger")
  );
  // Sort queue by segment progress descending (closest to charger first)
  queueA.sort((a, b) => b.segmentProgress - a.segmentProgress);
  queueA.forEach((c, idx) => { c.queueSlot = idx + 1; });

  const queueB = cars.filter(
    (c) =>
      c.targetStation === "B" &&
      c.willCharge &&
      !c.hasCharged &&
      c.status !== "charging" &&
      c.route[c.segmentIndex + 1]?.includes("charger")
  );
  queueB.sort((a, b) => b.segmentProgress - a.segmentProgress);
  queueB.forEach((c, idx) => { c.queueSlot = idx + 1; });

  for (const car of cars) {
    if (car.status === "completed" && car.hasCharged && (car.x < 15 || car.x > 1385)) {
      continue; // Car exited the map
    }

    const fromId = car.route[car.segmentIndex];
    const toId = car.route[car.segmentIndex + 1];

    if (!toId) {
      car.status = "completed";
      continue;
    }

    const fromNode = nodeMap.get(fromId);
    const toNode = nodeMap.get(toId);

    if (!fromNode || !toNode) {
      car.status = "completed";
      continue;
    }

    // ── CHARGING AT BAY NODE ──────────────────────────────────────────────────
    if (fromId.includes("charger") && car.willCharge && !car.hasCharged) {
      car.status = "charging";
      car.isStoppedInQueue = false;
      car.x = fromNode.x;
      car.y = fromNode.y;

      // Charge up smoothly
      const powerRate = car.allocatedPower > 0 ? (car.allocatedPower / 100) * 0.00015 : 0.00012;
      car.batteryLevel = Math.min(1.0, car.batteryLevel + powerRate * dt);
      car.color = agentColor(car.batteryLevel, car.isSelfish);

      // Finished charge when reached target SoC (85%-100%)
      if (car.batteryLevel >= car.targetSoC) {
        car.batteryLevel = Math.max(car.batteryLevel, car.targetSoC);
        car.hasCharged = true;
        car.status = "en_route";
      }
      continue; // Car stays parked in the bay while charging
    }

    // ── APPROACHING CHARGER: CHECK 3-BAY LIMIT & QUEUING ─────────────────────
    if (toId.includes("charger") && car.willCharge && !car.hasCharged) {
      const isStationA = car.targetStation === "A";
      const chargingCount = isStationA ? chargingAtA.length : chargingAtB.length;
      const myQueuePos = car.queueSlot ?? 1;

      // If all 3 bays are full, or this car is not first in line, it must wait in queue!
      const mustWait = chargingCount >= 3 || myQueuePos > (3 - chargingCount);

      if (mustWait) {
        // Queue stall thresholds along the approach road segment
        // Progress 0.85 = Queue #1, 0.65 = Queue #2, 0.45 = Queue #3, 0.25 = Queue #4, etc.
        const targetStopProgress = Math.max(0.10, 0.85 - (myQueuePos - 1) * 0.20);

        if (car.segmentProgress >= targetStopProgress) {
          // Stop in queue line on the road!
          car.segmentProgress = targetStopProgress;
          car.status = "waiting";
          car.isStoppedInQueue = true;
          // Position strictly on the road
          const segDx = toNode.x - fromNode.x;
          const segDy = toNode.y - fromNode.y;
          car.x = fromNode.x + segDx * car.segmentProgress;
          car.y = fromNode.y + segDy * car.segmentProgress;
          car.rotation = Math.atan2(segDy, segDx);
          continue; // Stopped and waiting
        }
      } else {
        // Free bay available and car is at the front: clear to enter bay!
        car.isStoppedInQueue = false;
        car.status = "en_route";
      }
    }

    // ── NORMAL ROAD TRAVERSAL ALONG ROUTE ─────────────────────────────────────
    const segDx = toNode.x - fromNode.x;
    const segDy = toNode.y - fromNode.y;
    const segLen = Math.sqrt(segDx * segDx + segDy * segDy);

    if (segLen < 0.1) {
      car.segmentIndex++;
      car.segmentProgress = 0;
      continue;
    }

    const speed = getSpeed(fromId, toId);

    // Deplete battery reserves whilst travelling!
    car.batteryLevel = Math.max(0.02, car.batteryLevel - speed * dt * 0.000035);
    car.color = agentColor(car.batteryLevel, car.isSelfish);

    car.segmentProgress += (speed * dt) / segLen;
    car.rotation = Math.atan2(segDy, segDx);

    if (car.segmentProgress >= 1) {
      car.segmentProgress = 0;
      car.segmentIndex++;
      car.x = toNode.x;
      car.y = toNode.y;

      // If arrived at charging bay
      if (toId.includes("charger") && car.willCharge && !car.hasCharged) {
        car.status = "charging";
      }
    } else {
      car.x = fromNode.x + segDx * car.segmentProgress;
      car.y = fromNode.y + segDy * car.segmentProgress;
    }
  }

  return cars.filter((c) => !(c.status === "completed" && c.hasCharged && (c.x < 15 || c.x > 1385)));
}

export function getNodeById(id: string): RoadNode | undefined {
  return nodeMap.get(id);
}

export { ROAD_NODES };
