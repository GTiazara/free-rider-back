export type RouteProfile = 'car' | 'motorcycle' | 'bicycle' | 'pedestrian';

export const ROUTE_PROFILES: readonly RouteProfile[] = [
  'car',
  'motorcycle',
  'bicycle',
  'pedestrian',
];

export interface RoutingPoint {
  lat: number;
  lon: number;
}

export interface RouteLane {
  directions: string[];
  valid: boolean;
  active: boolean;
}

export interface RouteStep {
  index: number;
  instruction: string;
  verbalInstruction: string;
  distanceMeters: number;
  durationSeconds: number;
  geometryIndex: number;
  endGeometryIndex: number;
  streetNames: string[];
  maneuverType: number;
  roundaboutExitCount: number | null;
  lanes: RouteLane[];
  speedLimitKmh: number | null;
}

/** Portion de géométrie homogène en limitation de vitesse (indices globaux). */
export interface RouteSpeedLimitRange {
  startGeometryIndex: number;
  endGeometryIndex: number;
  speedLimitKmh: number;
}

export interface RouteOption {
  id: string;
  profile: RouteProfile;
  distanceMeters: number;
  durationSeconds: number;
  geometry: RoutingPoint[];
  steps: RouteStep[];
  speedLimits?: RouteSpeedLimitRange[];
}

export interface RouteAvoidOptions {
  avoidHighways: boolean;
  avoidTolls: boolean;
  avoidFerries: boolean;
}

export interface RoutingQuery extends RouteAvoidOptions {
  from: RoutingPoint;
  to: RoutingPoint;
  profile: RouteProfile;
  alternatives: number;
  traffic: boolean;
}

export interface RoutingResponse {
  routes: RouteOption[];
}

export interface RoutingProvider {
  readonly name: 'valhalla';
  route(query: RoutingQuery): Promise<RouteOption[]>;
}

export const ROUTING_PROVIDER = Symbol('ROUTING_PROVIDER');
