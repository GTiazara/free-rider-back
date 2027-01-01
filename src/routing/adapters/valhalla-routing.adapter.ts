import {
  BadGatewayException,
  GatewayTimeoutException,
  HttpException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { decodePolyline } from '../polyline';
import type {
  RouteLane,
  RouteOption,
  RouteProfile,
  RouteSpeedLimitRange,
  RouteStep,
  RoutingPoint,
  RoutingProvider,
  RoutingQuery,
} from '../routing.types';

export const ROUTING_BAD_GATEWAY_MESSAGE =
  'Le service de calcul d’itinéraires est temporairement indisponible.';
export const ROUTING_TIMEOUT_MESSAGE =
  'Le service de calcul d’itinéraires a mis trop de temps à répondre.';
export const ROUTING_NO_ROUTE_MESSAGE =
  'Aucun itinéraire n’a pu être calculé entre ces deux points pour ce mode de déplacement.';

type ValhallaCosting = 'auto' | 'motorcycle' | 'bicycle' | 'pedestrian';

const COSTING_BY_PROFILE: Record<RouteProfile, ValhallaCosting> = {
  car: 'auto',
  motorcycle: 'motorcycle',
  bicycle: 'bicycle',
  pedestrian: 'pedestrian',
};

const MOTORIZED_PROFILES: readonly RouteProfile[] = ['car', 'motorcycle'];

export function buildValhallaCostingOptions(
  profile: RouteProfile,
  avoid: Pick<RoutingQuery, 'avoidHighways' | 'avoidTolls' | 'avoidFerries'>,
): Record<string, number> | undefined {
  const options: Record<string, number> = {};

  if (avoid.avoidHighways && MOTORIZED_PROFILES.includes(profile)) {
    options.use_highways = 0;
  }
  if (avoid.avoidTolls && MOTORIZED_PROFILES.includes(profile)) {
    options.use_tolls = 0;
  }
  if (avoid.avoidFerries) {
    options.use_ferry = 0;
  }

  return Object.keys(options).length > 0 ? options : undefined;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * Valhalla attend une date locale au format `AAAA-MM-JJTHH:mm` pour le routage
 * dépendant du trafic. On utilise l'heure locale du serveur, sans décalage.
 */
export function formatValhallaDateTime(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}`;
}

export function shouldSendValhallaDateTime(profile: RouteProfile, traffic: boolean): boolean {
  return traffic && MOTORIZED_PROFILES.includes(profile);
}

interface ValhallaLeg {
  shape?: unknown;
  maneuvers?: unknown;
}

interface ValhallaSummary {
  length?: unknown;
  time?: unknown;
}

interface ValhallaTrip {
  summary?: unknown;
  legs?: unknown;
}

interface ValhallaAlternate {
  trip?: unknown;
}

interface ValhallaResponse {
  trip?: unknown;
  alternates?: unknown;
}

interface ValhallaManeuver {
  type?: unknown;
  instruction?: unknown;
  verbal_pre_transition_instruction?: unknown;
  verbal_post_transition_instruction?: unknown;
  length?: unknown;
  time?: unknown;
  begin_shape_index?: unknown;
  end_shape_index?: unknown;
  street_names?: unknown;
  roundabout_exit_count?: unknown;
  lanes?: unknown;
}

interface ValhallaLane {
  directions?: unknown;
  valid?: unknown;
  active?: unknown;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function finiteNonNegative(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function nonNegativeInteger(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : fallback;
}

function parseLanes(raw: unknown): RouteLane[] {
  if (!Array.isArray(raw)) return [];
  const lanes: RouteLane[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    const lane = item as ValhallaLane;
    const directions = Array.isArray(lane.directions)
      ? lane.directions
          .map(direction => nonEmptyString(direction))
          .filter((direction): direction is string => direction !== null)
      : [];
    if (directions.length === 0) continue;
    lanes.push({
      directions,
      valid: lane.valid === true,
      active: lane.active === true,
    });
  }
  return lanes;
}

function clampIndex(value: number, geometryLength: number): number {
  if (geometryLength <= 0) return 0;
  return Math.min(geometryLength - 1, Math.max(0, value));
}

function parseManeuver(
  raw: unknown,
  index: number,
  geometryOriginIndex: number,
  geometryLength: number,
): RouteStep | null {
  if (!isPlainObject(raw)) return null;
  const maneuver = raw as ValhallaManeuver;
  const instruction = nonEmptyString(maneuver.instruction);
  if (!instruction) return null;

  const verbalInstruction =
    nonEmptyString(maneuver.verbal_pre_transition_instruction) ??
    nonEmptyString(maneuver.verbal_post_transition_instruction) ??
    instruction;

  const streetNames = Array.isArray(maneuver.street_names)
    ? maneuver.street_names
        .map(name => nonEmptyString(name))
        .filter((name): name is string => name !== null)
    : [];

  const beginIndex = clampIndex(
    geometryOriginIndex + nonNegativeInteger(maneuver.begin_shape_index, 0),
    geometryLength,
  );
  const rawEndIndex = clampIndex(
    geometryOriginIndex + nonNegativeInteger(maneuver.end_shape_index, 0),
    geometryLength,
  );

  return {
    index,
    instruction,
    verbalInstruction,
    distanceMeters: Math.round(finiteNonNegative(maneuver.length) * 1000),
    durationSeconds: Math.round(finiteNonNegative(maneuver.time)),
    geometryIndex: beginIndex,
    endGeometryIndex: Math.max(beginIndex, rawEndIndex),
    streetNames,
    maneuverType: nonNegativeInteger(maneuver.type, 0),
    roundaboutExitCount:
      typeof maneuver.roundabout_exit_count === 'number' &&
      Number.isInteger(maneuver.roundabout_exit_count) &&
      maneuver.roundabout_exit_count >= 0
        ? maneuver.roundabout_exit_count
        : null,
    lanes: parseLanes(maneuver.lanes),
    speedLimitKmh: null,
  };
}

function pointsEqual(a: RoutingPoint, b: RoutingPoint): boolean {
  return a.lat === b.lat && a.lon === b.lon;
}

interface ParsedLeg {
  shape: string;
  geometryOriginIndex: number;
  pointCount: number;
}

interface ParsedRoute {
  route: RouteOption;
  legs: ParsedLeg[];
  stepLegs: number[];
}

function parseTripDetailed(
  trip: unknown,
  id: string,
  profile: RouteProfile,
): ParsedRoute | null {
  if (!isPlainObject(trip)) return null;

  const summary = (trip as ValhallaTrip).summary;
  if (!isPlainObject(summary)) return null;

  const lengthKm = (summary as ValhallaSummary).length;
  const timeSeconds = (summary as ValhallaSummary).time;
  if (
    typeof lengthKm !== 'number' ||
    !Number.isFinite(lengthKm) ||
    lengthKm < 0 ||
    typeof timeSeconds !== 'number' ||
    !Number.isFinite(timeSeconds) ||
    timeSeconds < 0
  ) {
    return null;
  }

  const legs = (trip as ValhallaTrip).legs;
  if (!Array.isArray(legs) || legs.length === 0) return null;

  const geometry: RoutingPoint[] = [];
  const steps: RouteStep[] = [];
  const parsedLegs: ParsedLeg[] = [];
  const stepLegs: number[] = [];
  for (const rawLeg of legs) {
    if (!isPlainObject(rawLeg)) return null;
    const shape = (rawLeg as ValhallaLeg).shape;
    if (typeof shape !== 'string' || shape.length === 0) return null;

    const points = decodePolyline(shape, 6);
    if (points.length === 0) return null;

    const legIndex = parsedLegs.length;
    const geometryBefore = geometry.length;
    const previousLast = geometryBefore > 0 ? geometry[geometryBefore - 1] : null;
    const duplicateFirst = previousLast !== null && pointsEqual(previousLast, points[0]);
    const startLocalIndex = duplicateFirst ? 1 : 0;
    for (let i = startLocalIndex; i < points.length; i += 1) {
      geometry.push(points[i]);
    }
    // Index global dans la géométrie concaténée du point local d'indice 0.
    const geometryOriginIndex = geometryBefore - (duplicateFirst ? 1 : 0);
    parsedLegs.push({ shape, geometryOriginIndex, pointCount: points.length });

    const maneuvers = (rawLeg as ValhallaLeg).maneuvers;
    if (Array.isArray(maneuvers)) {
      for (const rawManeuver of maneuvers) {
        const step = parseManeuver(rawManeuver, steps.length, geometryOriginIndex, geometry.length);
        if (step) {
          steps.push(step);
          stepLegs.push(legIndex);
        }
      }
    }
  }

  if (geometry.length === 0) return null;

  return {
    route: {
      id,
      profile,
      distanceMeters: Math.round(lengthKm * 1000),
      durationSeconds: Math.round(timeSeconds),
      geometry,
      steps,
    },
    legs: parsedLegs,
    stepLegs,
  };
}

function parseValhallaResponse(
  payload: unknown,
  profile: RouteProfile,
  requestedAlternatives: number,
): ParsedRoute[] {
  if (!isPlainObject(payload)) {
    throw new BadGatewayException(ROUTING_BAD_GATEWAY_MESSAGE);
  }

  const response = payload as ValhallaResponse;
  const primary = parseTripDetailed(response.trip, 'primary', profile);
  if (!primary) {
    throw new BadGatewayException(ROUTING_BAD_GATEWAY_MESSAGE);
  }

  const routes: ParsedRoute[] = [primary];
  const alternates = Array.isArray(response.alternates) ? response.alternates : [];

  for (const rawAlternate of alternates) {
    if (routes.length - 1 >= requestedAlternatives) break;
    if (!isPlainObject(rawAlternate)) continue;
    const alternateTrip = (rawAlternate as ValhallaAlternate).trip;
    const parsed = parseTripDetailed(
      alternateTrip,
      `alternate-${routes.length}`,
      profile,
    );
    if (parsed) {
      routes.push(parsed);
    }
  }

  return routes;
}

export function normalizeValhallaResponse(
  payload: unknown,
  profile: RouteProfile,
  requestedAlternatives: number,
): RouteOption[] {
  return parseValhallaResponse(payload, profile, requestedAlternatives).map(
    parsed => parsed.route,
  );
}

const SPEED_LIMIT_ATTRIBUTES = [
  'edge.speed_limit',
  'edge.names',
  'edge.length',
  'edge.begin_shape_index',
  'edge.end_shape_index',
];
const SPEED_LIMIT_TIMEOUT_MS = 2000;
const MAX_SPEED_LIMIT_KMH = 300;

export interface SpeedLimitEdge {
  beginShapeIndex: number;
  endShapeIndex: number;
  speedLimitKmh: number | null;
}

function parseSpeedLimitEdges(payload: unknown): SpeedLimitEdge[] {
  if (!isPlainObject(payload) || !Array.isArray(payload.edges)) return [];
  const edges: SpeedLimitEdge[] = [];
  for (const rawEdge of payload.edges) {
    if (!isPlainObject(rawEdge)) continue;
    const begin = nonNegativeInteger(rawEdge.begin_shape_index, 0);
    const end = nonNegativeInteger(rawEdge.end_shape_index, begin);
    const rawLimit = rawEdge.speed_limit;
    const speedLimitKmh =
      typeof rawLimit === 'number' &&
      Number.isFinite(rawLimit) &&
      rawLimit > 0 &&
      rawLimit <= MAX_SPEED_LIMIT_KMH
        ? Math.round(rawLimit)
        : null;
    edges.push({
      beginShapeIndex: begin,
      endShapeIndex: Math.max(begin, end),
      speedLimitKmh,
    });
  }
  return edges;
}

function resolveSpeedLimitForRange(
  localStart: number,
  localEnd: number,
  edges: readonly SpeedLimitEdge[],
): number | null {
  let bestLimit: number | null = null;
  let bestOverlap = 0;
  for (const edge of edges) {
    if (edge.speedLimitKmh === null) continue;
    const overlap = Math.max(
      0,
      Math.min(localEnd, edge.endShapeIndex) - Math.max(localStart, edge.beginShapeIndex),
    );
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestLimit = edge.speedLimitKmh;
    }
  }
  return bestLimit;
}

function mergeSpeedLimitRanges(
  ranges: readonly RouteSpeedLimitRange[],
): RouteSpeedLimitRange[] {
  const sorted = [...ranges].sort(
    (a, b) => a.startGeometryIndex - b.startGeometryIndex || a.endGeometryIndex - b.endGeometryIndex,
  );
  const merged: RouteSpeedLimitRange[] = [];
  for (const range of sorted) {
    const previous = merged[merged.length - 1];
    if (
      previous &&
      previous.speedLimitKmh === range.speedLimitKmh &&
      previous.endGeometryIndex === range.startGeometryIndex
    ) {
      previous.endGeometryIndex = range.endGeometryIndex;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

export function buildSpeedLimitRanges(
  edges: readonly SpeedLimitEdge[],
  geometryOriginIndex: number,
  geometryLength: number,
): RouteSpeedLimitRange[] {
  const maxIndex = Math.max(0, geometryLength - 1);
  const ranges: RouteSpeedLimitRange[] = [];
  for (const edge of edges) {
    if (edge.speedLimitKmh === null) continue;
    const startGeometryIndex = Math.min(maxIndex, Math.max(0, geometryOriginIndex + edge.beginShapeIndex));
    const endGeometryIndex = Math.min(
      maxIndex,
      Math.max(startGeometryIndex, geometryOriginIndex + edge.endShapeIndex),
    );
    if (endGeometryIndex <= startGeometryIndex) continue;
    ranges.push({
      startGeometryIndex,
      endGeometryIndex,
      speedLimitKmh: edge.speedLimitKmh,
    });
  }
  return mergeSpeedLimitRanges(ranges);
}

async function enrichRouteSpeedLimits(
  parsedRoutes: readonly ParsedRoute[],
  costing: ValhallaCosting,
  baseUrl: string,
  userAgent: string,
  doFetch: typeof fetch,
): Promise<void> {
  const traceUrl = `${baseUrl}/trace_attributes`;
  const tasks: Array<Promise<void>> = [];
  const rangesByRoute = new Map<ParsedRoute, RouteSpeedLimitRange[]>();

  for (const parsed of parsedRoutes) {
    if (parsed.route.steps.length === 0) continue;
    const collectedRanges: RouteSpeedLimitRange[] = [];
    rangesByRoute.set(parsed, collectedRanges);
    parsed.legs.forEach((leg, legIndex) => {
      const stepIndexes: number[] = [];
      parsed.stepLegs.forEach((stepLegIndex, stepIndex) => {
        if (stepLegIndex === legIndex) stepIndexes.push(stepIndex);
      });
      if (stepIndexes.length === 0) return;

      tasks.push(
        (async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), SPEED_LIMIT_TIMEOUT_MS);
          try {
            const response = await doFetch(traceUrl, {
              method: 'POST',
              headers: {
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'User-Agent': userAgent,
              },
              body: JSON.stringify({
                encoded_polyline: leg.shape,
                costing,
                shape_match: 'map_snap',
                filters: { attributes: SPEED_LIMIT_ATTRIBUTES, action: 'include' },
              }),
              signal: controller.signal,
            });
            if (!response.ok) return;
            let payload: unknown;
            try {
              payload = await response.json();
            } catch {
              return;
            }
            const edges = parseSpeedLimitEdges(payload);
            if (edges.length === 0) return;
            collectedRanges.push(
              ...buildSpeedLimitRanges(edges, leg.geometryOriginIndex, parsed.route.geometry.length),
            );
            const maxLocalIndex = Math.max(0, leg.pointCount - 1);
            for (const stepIndex of stepIndexes) {
              const step = parsed.route.steps[stepIndex];
              if (!step) continue;
              const localStart = Math.min(
                maxLocalIndex,
                Math.max(0, step.geometryIndex - leg.geometryOriginIndex),
              );
              const localEnd = Math.min(
                maxLocalIndex,
                Math.max(localStart, step.endGeometryIndex - leg.geometryOriginIndex),
              );
              step.speedLimitKmh = resolveSpeedLimitForRange(localStart, localEnd, edges);
            }
          } catch {
            // Les limitations de vitesse sont un enrichissement optionnel :
            // toute indisponibilité laisse l'itinéraire exploitable sans limite.
          } finally {
            clearTimeout(timer);
          }
        })(),
      );
    });
  }

  if (tasks.length > 0) {
    await Promise.allSettled(tasks);
  }

  for (const [parsed, collectedRanges] of rangesByRoute) {
    parsed.route.speedLimits = mergeSpeedLimitRanges(collectedRanges);
  }
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' || error.name === 'TimeoutError')
  );
}

export class ValhallaRoutingAdapter implements RoutingProvider {
  readonly name = 'valhalla' as const;

  constructor(
    private readonly baseUrl: string,
    private readonly userAgent: string,
    private readonly timeoutMs: number,
    private readonly fetchImpl?: typeof fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async route(query: RoutingQuery): Promise<RouteOption[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const doFetch = this.fetchImpl ?? fetch;
    const url = `${this.baseUrl.replace(/\/+$/, '')}/route`;

    const costing = COSTING_BY_PROFILE[query.profile];
    const costingOptions = buildValhallaCostingOptions(query.profile, query);
    const requestBody: Record<string, unknown> = {
      locations: [
        { lat: query.from.lat, lon: query.from.lon },
        { lat: query.to.lat, lon: query.to.lon },
      ],
      costing,
      alternates: query.alternatives,
      units: 'kilometers',
      language: 'fr-FR',
      turn_lanes: true,
    };
    if (costingOptions) {
      requestBody.costing_options = { [costing]: costingOptions };
    }
    if (shouldSendValhallaDateTime(query.profile, query.traffic)) {
      requestBody.date_time = {
        type: 1,
        value: formatValhallaDateTime(this.now()),
      };
    }

    try {
      const response = await doFetch(url, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'User-Agent': this.userAgent,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (!response.ok) {
        if (
          response.status >= 400 &&
          response.status < 500 &&
          response.status !== 408 &&
          response.status !== 429
        ) {
          throw new UnprocessableEntityException(ROUTING_NO_ROUTE_MESSAGE);
        }
        if (response.status === 408) {
          throw new GatewayTimeoutException(ROUTING_TIMEOUT_MESSAGE);
        }
        throw new BadGatewayException(ROUTING_BAD_GATEWAY_MESSAGE);
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new BadGatewayException(ROUTING_BAD_GATEWAY_MESSAGE);
      }

      const parsedRoutes = parseValhallaResponse(payload, query.profile, query.alternatives);
      if (MOTORIZED_PROFILES.includes(query.profile)) {
        await enrichRouteSpeedLimits(
          parsedRoutes,
          costing,
          this.baseUrl.replace(/\/+$/, ''),
          this.userAgent,
          doFetch,
        );
      }
      return parsedRoutes.map(parsed => parsed.route);
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }
      if (isAbortError(error)) {
        throw new GatewayTimeoutException(ROUTING_TIMEOUT_MESSAGE);
      }
      throw new BadGatewayException(ROUTING_BAD_GATEWAY_MESSAGE);
    } finally {
      clearTimeout(timer);
    }
  }
}
