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

export interface RouteOption {
  id: string;
  profile: RouteProfile;
  distanceMeters: number;
  durationSeconds: number;
  geometry: RoutingPoint[];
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
}

export interface RoutingResponse {
  routes: RouteOption[];
}

export interface RoutingProvider {
  readonly name: 'valhalla';
  route(query: RoutingQuery): Promise<RouteOption[]>;
}

export const ROUTING_PROVIDER = Symbol('ROUTING_PROVIDER');
