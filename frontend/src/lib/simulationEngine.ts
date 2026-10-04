/**
 * SimulationEngine — manages EV car agents on the road graph.
 * Runs in the browser and is ready to be replaced/extended by Python agent logic via WebSocket.
 */

import {
  ROAD_NODES,
  ROUTE_A_TO_B,
  ROUTE_B_TO_A,
  nodeMap,
  type RoadNode,
} from "./roadGraph";

export type CarStatus = "en_route" | "waiting" | "charging" | "completed";
export type CarDirection = "A_to_B" | "B_to_A";

export interface SimCar {
  id: string;
  direction: CarDirection;
  /** Ordered list of node IDs to traverse */
  route: string[];
  /** Index into `route` of the current segment start */
  segmentIndex: number;
  /** Progress along the current segment (0 → 1) */
  segmentProgress: number;
  /** Current pixel position */
  x: number;
  y: number;
  /** Rotation in radians (0 = right, CCW positive) */
  rotation: number;
  /** Speed in pixels per millisecond */
  speedPxMs: number;
  status: CarStatus;
  /** 0–1 battery level */
  batteryLevel: number;
  /** Urgency score from the agent formula */
  urgencyScore: number;
  /** Color accent for rendering */
  color: string;
  /** Whether the car is stopped at a tollbooth */
  tollStopMs: number;
  /** ms remaining at toll */
  tollRemainingMs: number;
  /** Whether car should charge at a charger */
  willCharge: boolean;
  /** ms remaining charging */
  chargeRemainingMs: number;
}

const CAR_COLORS = [
  "#38bdf8", // sky blue
  "#a78bfa", // violet
  "#34d399", // emerald
  "#fb923c", // orange
  "#f472b6", // pink
  "#facc15", // yellow
  "#60a5fa", // blue
  "#4ade80", // green
];

let carCounter = 0;

/** Speed categories in px/ms */
const HIGHWAY_SPEED = 0.10; // ~100km/h equivalent
const LOCAL_SPEED   = 0.05;
const INTERNAL_SPEED= 0.035;
const TOLL_SPEED    = 0.025;

export function createCar(direction: CarDirection): SimCar {
  const id = `car_${++carCounter}`;
  const route = direction === "A_to_B" ? [...ROUTE_A_TO_B] : [...ROUTE_B_TO_A];
  const startNode = nodeMap.get(route[0])!;
  const battery = 0.15 + Math.random() * 0.5; // 15–65%
  const reputation = 0.5 + Math.random() * 1.0;
  const distance = 5 + Math.random() * 20;
  const urgency =
    0.5 * (1 - battery) + 0.3 * (1 / distance) + 0.2 * reputation;

  return {
    id,
    direction,
    route,
    segmentIndex: 0,
    segmentProgress: 0,
    x: startNode.x,
    y: startNode.y,
    rotation: direction === "A_to_B" ? 0 : Math.PI,
    speedPxMs: LOCAL_SPEED,
    status: "en_route",
    batteryLevel: battery,
    urgencyScore: urgency,
    color: CAR_COLORS[carCounter % CAR_COLORS.length],
    willCharge: Math.random() < 0.5,
    tollStopMs: 600 + Math.random() * 800, // 0.6–1.4s toll stop
    tollRemainingMs: 0,
    chargeRemainingMs: 0,
  };
}

/** Get the appropriate speed for a segment */
function getSegmentSpeed(fromId: string, toId: string): number {
  const isToll = fromId.includes("tollbooth") || toId.includes("tollbooth");
  const isInternal = fromId.includes("charger") || toId.includes("charger") ||
                     fromId.includes("spawn") || toId.includes("spawn");
  const isHighway = fromId.includes("road_wp") || toId.includes("road_wp");
  if (isToll) return TOLL_SPEED;
  if (isInternal) return INTERNAL_SPEED;
  if (isHighway) return HIGHWAY_SPEED;
  return LOCAL_SPEED;
}

/**
 * Update all cars by `dt` milliseconds.
 * Returns the updated array (mutates in place for performance).
 */
export function tickCars(cars: SimCar[], dt: number): SimCar[] {
  for (const car of cars) {
    if (car.status === "completed") continue;

    // Toll stop
    if (car.tollRemainingMs > 0) {
      car.tollRemainingMs = Math.max(0, car.tollRemainingMs - dt);
      continue;
    }

    // Charging stop
    if (car.chargeRemainingMs > 0) {
      car.status = "charging";
      car.chargeRemainingMs = Math.max(0, car.chargeRemainingMs - dt);
      car.batteryLevel = Math.min(1, car.batteryLevel + 0.0001 * dt);
      if (car.chargeRemainingMs <= 0) {
        car.status = "en_route";
      }
      continue;
    }

    const fromId = car.route[car.segmentIndex];
    const toId   = car.route[car.segmentIndex + 1];
    if (!toId) { car.status = "completed"; continue; }

    const fromNode = nodeMap.get(fromId)!;
    const toNode   = nodeMap.get(toId)!;

    const speed = getSegmentSpeed(fromId, toId);
    const segDx = toNode.x - fromNode.x;
    const segDy = toNode.y - fromNode.y;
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

      // No special stop at cross-road — cars pass through smoothly
      // Check for charger arrival (only if willCharge and charger node)
      if (car.willCharge && toId.includes("charger")) {
        car.chargeRemainingMs = 2000 + Math.random() * 3000;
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
