/**
 * SimulationEngine — manages EV car agents on the road graph.
 * Supports 4 route directions:
 * - A_to_B: West → East (top lane, straight)
 * - B_to_A: East → West (bottom lane, straight)
 * - N_to_S: North → South (middle cross-road, straight)
 * - S_to_N: South → North (middle cross-road, straight)
 */

import {
  ROUTE_A_TO_B,
  ROUTE_B_TO_A,
  ROUTE_N_TO_S,
  ROUTE_S_TO_N,
  ROUTE_A_TO_B_CHARGE,
  ROUTE_B_TO_A_CHARGE,
  nodeMap,
  type RoadNode,
  ROAD_NODES,
} from "./roadGraph";

export type CarStatus = "en_route" | "charging" | "completed";
export type CarDirection = "A_to_B" | "B_to_A" | "N_to_S" | "S_to_N";

export interface SimCar {
  id: string;
  direction: CarDirection;
  route: string[];
  segmentIndex: number;
  segmentProgress: number;
  x: number;
  y: number;
  /** Rotation in radians (atan2(dy, dx)) */
  rotation: number;
  status: CarStatus;
  batteryLevel: number;
  urgencyScore: number;
  color: string;
  willCharge: boolean;
  chargeRemainingMs: number;
}

const CAR_COLORS = [
  "#38bdf8", // electric sky
  "#a78bfa", // purple
  "#34d399", // emerald
  "#fb923c", // amber
  "#f472b6", // rose
  "#facc15", // gold
  "#60a5fa", // sapphire
  "#4ade80", // neon green
];

let carCounter = 0;

// Speeds in px/ms
const HIGHWAY_SPEED  = 0.14;
const LOCAL_SPEED    = 0.08;
const INTERNAL_SPEED = 0.04;

function getSpeed(fromId: string, toId: string): number {
  if (fromId.includes("charger") || toId.includes("charger")) return INTERNAL_SPEED;
  if (fromId.includes("spawn")   || toId.includes("exit"))    return LOCAL_SPEED;
  return HIGHWAY_SPEED;
}

/** Initial rotation so car faces correctly on spawn */
function initialRotation(dir: CarDirection): number {
  switch (dir) {
    case "A_to_B": return 0;           // facing right
    case "B_to_A": return Math.PI;     // facing left
    case "N_to_S": return Math.PI / 2; // facing down
    case "S_to_N": return -Math.PI / 2;// facing up
  }
}

export function createCar(direction: CarDirection): SimCar {
  const id = `car_${++carCounter}`;
  const willCharge = (direction === "A_to_B" || direction === "B_to_A") && Math.random() < 0.35;

  let route: string[];
  if (direction === "A_to_B") {
    route = willCharge ? [...ROUTE_A_TO_B_CHARGE] : [...ROUTE_A_TO_B];
  } else if (direction === "B_to_A") {
    route = willCharge ? [...ROUTE_B_TO_A_CHARGE] : [...ROUTE_B_TO_A];
  } else if (direction === "N_to_S") {
    route = [...ROUTE_N_TO_S];
  } else {
    route = [...ROUTE_S_TO_N];
  }

  const startNode = nodeMap.get(route[0]);
  const startX = startNode ? startNode.x : 0;
  const startY = startNode ? startNode.y : 0;

  const battery = willCharge ? (0.15 + Math.random() * 0.25) : (0.50 + Math.random() * 0.45);
  const reputation = 0.5 + Math.random();
  const distance = 5 + Math.random() * 20;
  const urgency = 0.5 * (1 - battery) + 0.3 * (1 / distance) + 0.2 * reputation;

  return {
    id,
    direction,
    route,
    segmentIndex: 0,
    segmentProgress: 0,
    x: startX,
    y: startY,
    rotation: initialRotation(direction),
    status: "en_route",
    batteryLevel: battery,
    urgencyScore: urgency,
    color: CAR_COLORS[carCounter % CAR_COLORS.length],
    willCharge,
    chargeRemainingMs: 0,
  };
}

export function tickCars(cars: SimCar[], dt: number): SimCar[] {
  for (const car of cars) {
    if (car.status === "completed") continue;

    // Charging pause
    if (car.chargeRemainingMs > 0) {
      car.status = "charging";
      car.chargeRemainingMs = Math.max(0, car.chargeRemainingMs - dt);
      car.batteryLevel = Math.min(1, car.batteryLevel + 0.00015 * dt);
      if (car.chargeRemainingMs <= 0) {
        car.status = "en_route";
      }
      continue;
    }

    const fromId = car.route[car.segmentIndex];
    const toId   = car.route[car.segmentIndex + 1];
    if (!toId) {
      car.status = "completed";
      continue;
    }

    const fromNode = nodeMap.get(fromId);
    const toNode   = nodeMap.get(toId);

    if (!fromNode || !toNode) {
      car.status = "completed";
      continue;
    }

    const speed  = getSpeed(fromId, toId);
    const segDx  = toNode.x - fromNode.x;
    const segDy  = toNode.y - fromNode.y;
    const segLen = Math.sqrt(segDx * segDx + segDy * segDy);

    if (segLen < 0.1) {
      car.segmentIndex++;
      car.segmentProgress = 0;
      continue;
    }

    car.segmentProgress += (speed * dt) / segLen;
    car.rotation = Math.atan2(segDy, segDx);

    if (car.segmentProgress >= 1) {
      car.segmentProgress = 0;
      car.segmentIndex++;
      car.x = toNode.x;
      car.y = toNode.y;

      // Charge if arrived at a charging bay
      if (car.willCharge && toId.includes("charger")) {
        car.chargeRemainingMs = 2500 + Math.random() * 2000;
        car.status = "charging";
      }
    } else {
      car.x = fromNode.x + segDx * car.segmentProgress;
      car.y = fromNode.y + segDy * car.segmentProgress;
    }
  }

  return cars.filter((c) => c.status !== "completed");
}

export function getNodeById(id: string): RoadNode | undefined {
  return nodeMap.get(id);
}

export { ROAD_NODES };
