import {
  BadGatewayException,
  GatewayTimeoutException,
  HttpException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { decodePolyline } from '../polyline';
import type {
  RouteOption,
  RouteProfile,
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

interface ValhallaLeg {
  shape?: unknown;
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTrip(trip: unknown, id: string, profile: RouteProfile): RouteOption | null {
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
  for (const rawLeg of legs) {
    if (!isPlainObject(rawLeg)) return null;
    const shape = (rawLeg as ValhallaLeg).shape;
    if (typeof shape !== 'string' || shape.length === 0) return null;

    const points = decodePolyline(shape, 6);
    if (points.length === 0) return null;

    for (const point of points) {
      const last = geometry[geometry.length - 1];
      if (last && last.lat === point.lat && last.lon === point.lon) {
        continue;
      }
      geometry.push(point);
    }
  }

  if (geometry.length === 0) return null;

  return {
    id,
    profile,
    distanceMeters: Math.round(lengthKm * 1000),
    durationSeconds: Math.round(timeSeconds),
    geometry,
  };
}

export function normalizeValhallaResponse(
  payload: unknown,
  profile: RouteProfile,
  requestedAlternatives: number,
): RouteOption[] {
  if (!isPlainObject(payload)) {
    throw new BadGatewayException(ROUTING_BAD_GATEWAY_MESSAGE);
  }

  const response = payload as ValhallaResponse;
  const primary = parseTrip(response.trip, 'primary', profile);
  if (!primary) {
    throw new BadGatewayException(ROUTING_BAD_GATEWAY_MESSAGE);
  }

  const routes: RouteOption[] = [primary];
  const alternates = Array.isArray(response.alternates) ? response.alternates : [];

  for (const rawAlternate of alternates) {
    if (routes.length - 1 >= requestedAlternatives) break;
    if (!isPlainObject(rawAlternate)) continue;
    const alternateTrip = (rawAlternate as ValhallaAlternate).trip;
    const parsed = parseTrip(alternateTrip, `alternate-${routes.length}`, profile);
    if (parsed) {
      routes.push(parsed);
    }
  }

  return routes;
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
    };
    if (costingOptions) {
      requestBody.costing_options = { [costing]: costingOptions };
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

      return normalizeValhallaResponse(payload, query.profile, query.alternatives);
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
