import { Injectable } from '@angular/core';
import * as L from 'leaflet';
import '../../shared/leaflet/leaflet-plugins'; // adds L.Routing
import { LatLngLike, distanceMeters } from '../../shared/utils/geo';
import { HOME_CONFIG } from '../home.config';
import { clusterHotspots, demandLevel } from '../logic/demand-model';
import { Hotspot, PlannedRoute, RouteInstruction, RouteStop } from '../models/home.models';

/** Minutes a driver spends at a hotspot before driving on (used to estimate the next arrival). */
export const STOP_MINUTES = 5;
/** Streets are not straight: the driven distance is about this much longer than as the crow flies. */
const DETOUR = 1.3;

/** When the driver arrives after `meters` from `from` (straight-line distance, unless `detour` = 1). */
export function arrivalTime(from: Date, meters: number, detour = DETOUR): Date {
  const seconds = (meters * detour) / (HOME_CONFIG.avgCitySpeedKmh / 3.6);
  return new Date(from.getTime() + seconds * 1000);
}

/** Fields of an OSRM instruction that the @types package does not declare. */
interface OsrmInstruction extends L.Routing.IInstruction {
  index: number;
  modifier?: string;
}
interface OsrmRoute extends L.Routing.IRoute {
  waypointIndices?: number[];
}

/**
 * Recommends hotspots to drive past and routes them over real streets (OSRM).
 */
@Injectable({ providedIn: 'root' })
export class RoutePlannerService {
  /** One router per language: OSRM turn instructions ("Turn left onto …") come in that language. */
  private readonly routers = new Map<string, L.Routing.IRouter>();

  private router(language: string): L.Routing.IRouter {
    let router = this.routers.get(language);
    if (!router) {
      router = L.Routing.osrmv1({ serviceUrl: HOME_CONFIG.osrmUrl, profile: 'driving', language } as L.Routing.OSRMOptions);
      this.routers.set(language, router);
    }
    return router;
  }

  /**
   * Best hotspots to drive past, leaving at `start`. Time-aware: every candidate is judged on how busy
   * it will be when the driver gets there (`demandAt` gives the hotspots at any moment), so a place
   * that only gets busy later (an event that ends at 03:00) is not visited too early.
   * Stops are picked one by one (demand at arrival vs. distance from the previous stop).
   * Hotspots within 350 m of the driver or of an earlier stop are skipped: the driver is already there.
   */
  pickStops(from: L.LatLng, start: Date, demandAt: (time: Date) => Hotspot[]): Hotspot[] {
    const cache = new Map<number, Hotspot[]>();
    const clustersAt = (time: Date): Hotspot[] => {
      const minute = Math.round(time.getTime() / 60_000);
      let clusters = cache.get(minute);
      if (!clusters) cache.set(minute, (clusters = clusterHotspots(demandAt(new Date(minute * 60_000)))));
      return clusters;
    };
    /** The hotspot at `place` at `time` (null = nothing busy there then). */
    const at = (place: LatLngLike, time: Date): Hotspot | null =>
      clustersAt(time).find((c) => distanceMeters(c, place) < 450) ?? null;

    const picked: Hotspot[] = [];
    const visited: LatLngLike[] = [from];
    let current: LatLngLike = from;
    let time = start;
    while (picked.length < HOME_CONFIG.maxStops) {
      let best: { spot: Hotspot; score: number } | null = null;
      for (const candidate of clustersAt(time)) {
        if (visited.some((v) => distanceMeters(v, candidate) <= 350)) continue;
        const eta = arrivalTime(time, distanceMeters(current, candidate));
        const spot = at(candidate, eta);
        if (!spot || spot.intensity < 0.25) continue;
        const score = spot.intensity / (1 + distanceMeters(current, candidate) / 4000);
        if (!best || score > best.score) best = { spot: { ...spot, lat: candidate.lat, lng: candidate.lng, eta }, score };
      }
      if (!best) break;
      picked.push(best.spot);
      visited.push(best.spot);
      current = best.spot;
      time = new Date(best.spot.eta!.getTime() + STOP_MINUTES * 60_000);
    }
    if (picked.length) return picked;

    // Quiet hours: still drive towards the two best places, nearest first.
    const quiet = clustersAt(start)
      .filter((c) => distanceMeters(from, c) > 350)
      .sort((a, b) => b.intensity - a.intensity)
      .slice(0, 2)
      .sort((a, b) => distanceMeters(from, a) - distanceMeters(from, b));
    let prev: LatLngLike = from;
    time = start;
    return quiet.map((spot) => {
      time = arrivalTime(time, distanceMeters(prev, spot));
      prev = spot;
      return { ...spot, eta: time };
    });
  }

  /**
   * Busy hotspots (demand at least "busy") that the route drives right past without stopping.
   * The caller adds them as stops, so the driver does not pass a crowd on the way.
   */
  passedHotspots(route: PlannedRoute, start: Date, demandAt: (time: Date) => Hotspot[]): Hotspot[] {
    const stops = route.stops;
    const found: Array<Hotspot & { at: number }> = [];
    for (const spot of clusterHotspots(demandAt(start))) {
      if (stops.some((s) => distanceMeters(s, spot) <= 350)) continue;
      if (distanceMeters(route.path[0], spot) <= 350) continue; // where the driver already is
      const index = nearestIndex(route.path, L.latLng(spot.lat, spot.lng), 0);
      if (route.path[index].distanceTo([spot.lat, spot.lng]) > 150) continue;
      const eta = arrivalTime(start, route.cum[index], 1); // distance along the streets
      const now = clusterHotspots(demandAt(eta)).find((c) => distanceMeters(c, spot) < 450);
      if (now && demandLevel(now.intensity) !== 'mod') found.push({ ...now, lat: spot.lat, lng: spot.lng, eta, at: route.cum[index] });
    }
    return found.sort((a, b) => a.at - b.at).map(({ at, ...spot }) => spot);
  }

  /** Street route from `from` past all `targets`. Falls back to straight lines when OSRM is unreachable. */
  plan(from: L.LatLng, targets: Hotspot[], language = 'en'): Promise<PlannedRoute> {
    const points = [from, ...targets.map((t) => L.latLng(t.lat, t.lng))];
    return new Promise((resolve) => {
      this.router(language).route(
        points.map((p) => L.Routing.waypoint(p)),
        (error?: L.Routing.IError, routes?: L.Routing.IRoute[]) => {
          const route = routes?.[0] as OsrmRoute | undefined;
          if (error || !route?.coordinates?.length) {
            resolve(buildRoute(points, [], targets, null, true));
            return;
          }
          resolve(
            buildRoute(
              route.coordinates,
              (route.instructions ?? []) as OsrmInstruction[],
              targets,
              route.waypointIndices ?? null,
              false,
            ),
          );
        },
      );
    });
  }
}

function buildRoute(
  coordinates: L.LatLng[],
  rawInstructions: OsrmInstruction[],
  targets: Hotspot[],
  waypointIndices: number[] | null,
  straightLine: boolean,
): PlannedRoute {
  const path = coordinates.map((c) => L.latLng(c.lat, c.lng));
  const cum = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + path[i - 1].distanceTo(path[i]));

  // Distance along the route of every stop (waypoint 0 is the driver).
  let searchFrom = 0;
  const stops: RouteStop[] = targets.map((target, i) => {
    const index = waypointIndices?.[i + 1] ?? nearestIndex(path, L.latLng(target.lat, target.lng), searchFrom);
    searchFrom = index;
    return { ...target, at: cum[Math.min(index, cum.length - 1)], done: false };
  });

  const instructions: RouteInstruction[] = rawInstructions.map((i) => ({
    index: i.index,
    text: i.text ?? i.road ?? '',
    modifier: i.modifier,
  }));

  return { path, cum, length: cum[cum.length - 1], instructions, stops, straightLine };
}

function nearestIndex(path: L.LatLng[], point: L.LatLng, from: number): number {
  let best = from;
  let bestDistance = Infinity;
  for (let i = from; i < path.length; i++) {
    const d = point.distanceTo(path[i]);
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  }
  return best;
}
