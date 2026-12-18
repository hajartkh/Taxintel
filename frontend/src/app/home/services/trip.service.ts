import { DestroyRef, Injectable, NgZone, computed, effect, inject, signal } from '@angular/core';
import * as L from 'leaflet';
import { Subject } from 'rxjs';
import { I18nService, Message } from '../../core/i18n/i18n.service';
import { SimulationService } from '../../core/simulation.service';
import { FavoritesService } from '../../favorites/favorites.service';
import { bearing } from '../../shared/utils/geo';
import { clamp } from '../../shared/utils/math';
import { HOME_CONFIG } from '../home.config';
import { computeHotspots, demandLevel } from '../logic/demand-model';
import { Hotspot, PlannedRoute } from '../models/home.models';
import { HomeStore } from '../state/home.store';
import { RoutePlannerService, STOP_MINUTES, arrivalTime } from './route-planner.service';
import { ToastService } from './toast.service';

export type TripStatus = 'idle' | 'driving' | 'paused';
export type Turn = 'left' | 'right' | 'straight';

export interface NavHint {
  /** Distance to the next turn (or to the destination). */
  meters: number;
  /** OSRM instruction in the chosen language; null = "to destination". */
  text: string | null;
  turn: Turn;
}

/** Position of the car on one animation frame. */
export interface TripFrame {
  position: L.LatLng;
  heading: number;
  /** Route still to drive; only set a few times per second. */
  remaining?: L.LatLng[];
}

/**
 * Driver position, the recommended route and the driving simulation
 * (the simulation logic comes from main.html / the route finder).
 * Provided by HomeComponent.
 */
@Injectable()
export class TripService {
  private readonly store = inject(HomeStore);
  private readonly planner = inject(RoutePlannerService);
  private readonly toast = inject(ToastService);
  private readonly zone = inject(NgZone);
  private readonly i18n = inject(I18nService);
  private readonly chosenRoute = inject(FavoritesService).chosenRoute;

  /** Where the driver stands while no trip is running (dummy GPS: click the map to move). */
  readonly driverPosition = signal(L.latLng(HOME_CONFIG.driverStart.lat, HOME_CONFIG.driverStart.lng));
  readonly route = signal<PlannedRoute | null>(null);
  readonly status = signal<TripStatus>('idle');
  /** Simulated speed, set on the Settings page. */
  readonly speedKmh = inject(SimulationService).speedKmh;
  readonly follow = signal(true);
  /** Status line under the smart route (a message, so it follows a language change). */
  readonly info = signal<Message | null>(null);
  readonly nav = signal<NavHint | null>(null);

  readonly active = computed(() => this.status() !== 'idle');
  readonly canStart = computed(() => (this.route()?.path.length ?? 0) > 1);

  private readonly frames = new Subject<TripFrame>();
  /** Emits on every animation frame while driving, outside the Angular zone (no change detection). */
  readonly frames$ = this.frames.asObservable();

  private livePosition = this.driverPosition();
  private travelled = 0;
  private seg = 0;
  private rafId = 0;
  private lastFrame = 0;
  private lastUiUpdate = 0;
  private routeKey = '';
  private request = 0;

  constructor() {
    // Re-plan when the forecast (hotspots) or the driver's position changes, debounced.
    // A new language also re-plans, so the turn instructions are in that language.
    effect((onCleanup) => {
      const hotspots = this.store.hotspots();
      const start = this.store.forecastTime(); // the route is planned for the time on the forecast slider
      const from = this.driverPosition();
      const language = this.i18n.lang();
      this.chosenRoute();
      const timer = setTimeout(() => void this.replan(hotspots, start, from, language), 350);
      onCleanup(() => clearTimeout(timer));
    });

    inject(DestroyRef).onDestroy(() => {
      cancelAnimationFrame(this.rafId);
      this.frames.complete();
    });
  }

  /** Position of the car right now (also while driving). */
  currentPosition(): L.LatLng {
    return this.active() ? this.livePosition : this.driverPosition();
  }

  /** The part of the route that still has to be driven. */
  remainingPath(): L.LatLng[] {
    const route = this.route();
    if (!route) return [];
    return this.active() ? [this.livePosition, ...route.path.slice(this.seg + 1)] : route.path;
  }

  /** Start, pause or resume the recommended route. */
  toggle(): void {
    if (this.status() === 'driving') {
      cancelAnimationFrame(this.rafId);
      this.status.set('paused');
      return;
    }
    if (!this.canStart()) return;
    if (this.status() === 'idle') this.livePosition = this.driverPosition();
    this.status.set('driving');
    this.updateNav();
    this.lastFrame = performance.now();
    this.zone.runOutsideAngular(() => (this.rafId = requestAnimationFrame(this.tick)));
  }

  /** End the trip where the car is now; a new route is planned from there. */
  stop(): void {
    if (!this.active()) return;
    this.endTrip(this.livePosition);
    this.toast.show(this.i18n.t('toast.stopped'));
  }

  /** Simulated GPS: put the driver somewhere else. */
  moveDriver(position: L.LatLng): void {
    if (this.active()) {
      this.toast.show(this.i18n.t('toast.endFirst'));
      return;
    }
    this.driverPosition.set(position);
    this.toast.show(this.i18n.t('toast.moved'));
  }

  // ---------- Planning ----------
  private async replan(hotspots: Hotspot[], start: Date, idlePosition: L.LatLng, language: string): Promise<void> {
    const active = this.active();
    const from = active ? this.livePosition : idlePosition;
    const demandAt = (time: Date) => computeHotspots(time, this.store.busyAreas(), this.store.events());
    const chosen = this.chosenStops(active, hotspots);
    const targets = chosen ?? this.planner.pickStops(from, start, demandAt);
    // Same stops as now? Then only refresh their demand. (While driving, the position may change freely.)
    const key =
      `${language}:` + targets.map((t) => t.id).join('|') + (active ? '' : `@${from.lat.toFixed(4)},${from.lng.toFixed(4)}`);
    if (key === this.routeKey) {
      this.route.update((r) => r && withArrivalTimes({
        ...r,
        stops: r.stops.map((s) => {
          const t = targets.find((x) => x.id === s.id);
          return t ? { ...s, intensity: t.intensity, reason: t.reason } : s;
        }),
      }, active ? new Date() : start));
      return;
    }
    this.routeKey = key;
    if (!targets.length) return;

    const request = ++this.request;
    this.info.set({ key: 'trip.calculating' });
    let route = await this.planner.plan(from, targets, language);
    if (request !== this.request) return; // a newer request is underway

    // Does the recommended route drive right past another busy place? Then stop there too.
    if (!chosen && !route.straightLine) {
      const passed = this.planner.passedHotspots(route, start, demandAt).slice(0, 2);
      if (passed.length) {
        const all = [...targets, ...passed].sort((a, b) => stopDistance(route, a) - stopDistance(route, b));
        route = await this.planner.plan(from, all, language);
        if (request !== this.request) return;
      }
    }
    // Arrival times along the real streets (shown per stop)
    route = withArrivalTimes(route, active ? new Date() : start);

    this.travelled = 0;
    this.seg = 0;
    this.route.set(route);
    if (route.straightLine) this.info.set({ key: 'trip.straightLine' });
    else this.info.set({ key: this.active() ? 'trip.updated' : 'trip.ready' });
  }

  /** Stops still to drive of the saved route the driver chose; null = use the recommended route. */
  private chosenStops(active: boolean, hotspots: Hotspot[]): Hotspot[] | null {
    const chosen = this.chosenRoute();
    if (!chosen) return null;
    if (active) return this.route()?.stops.filter((s) => !s.done) ?? [];
    return chosen.stops.map((s) => ({
      ...s,
      spread: 0,
      intensity: 0,
      reason: { key: 'route.savedStop' },
      ...hotspots.find((h) => h.lat === s.lat && h.lng === s.lng), // how busy it is there now
      id: `${chosen._id}@${s.lat},${s.lng}`,
    }));
  }

  // ---------- Simulation ----------
  private readonly tick = (t: number): void => {
    const route = this.route();
    if (!route) return;
    const dt = Math.min((t - this.lastFrame) / 1000, 0.25); // clamp after the tab was in the background
    this.lastFrame = t;
    this.travelled += (this.speedKmh() / 3.6) * dt;

    if (this.travelled >= route.length) {
      this.zone.run(() => this.arrive(route));
      return;
    }

    const { position, heading } = this.positionAt(route, this.travelled);
    this.livePosition = position;
    const uiDue = t - this.lastUiUpdate > 250;
    this.frames.next({ position, heading, remaining: uiDue ? [position, ...route.path.slice(this.seg + 1)] : undefined });

    const next = route.stops.findIndex((s) => !s.done);
    if (next >= 0 && next < route.stops.length - 1 && this.travelled >= route.stops[next].at - 15) {
      this.zone.run(() => this.passStop(next));
    }
    if (uiDue) {
      this.lastUiUpdate = t;
      this.zone.run(() => this.updateNav());
    }
    this.rafId = requestAnimationFrame(this.tick);
  };

  private positionAt(route: PlannedRoute, distance: number): { position: L.LatLng; heading: number } {
    const { path, cum } = route;
    while (this.seg < cum.length - 2 && cum[this.seg + 1] < distance) this.seg++;
    const a = path[this.seg];
    const b = path[this.seg + 1];
    const f = clamp((distance - cum[this.seg]) / (cum[this.seg + 1] - cum[this.seg] || 1), 0, 1);
    return {
      position: L.latLng(a.lat + (b.lat - a.lat) * f, a.lng + (b.lng - a.lng) * f),
      heading: bearing(a, b),
    };
  }

  private passStop(index: number): void {
    const route = this.route();
    if (!route) return;
    const stop = route.stops[index];
    this.route.set({ ...route, stops: route.stops.map((s, i) => (i === index ? { ...s, done: true } : s)) });
    const level = this.i18n.t(`demand.${demandLevel(stop.intensity)}`).toLocaleLowerCase(this.i18n.locale());
    this.toast.show(this.i18n.t('toast.hotspotReached', { name: stop.name, level }));
  }

  private arrive(route: PlannedRoute): void {
    const end = route.path[route.path.length - 1];
    this.route.set({ ...route, stops: route.stops.map((s) => ({ ...s, done: true })) });
    this.endTrip(end);
    const last = route.stops[route.stops.length - 1];
    this.toast.show(this.i18n.t('toast.completed', { name: last?.name ?? this.i18n.t('toast.destination') }));
  }

  private endTrip(position: L.LatLng): void {
    cancelAnimationFrame(this.rafId);
    this.status.set('idle');
    this.nav.set(null);
    this.routeKey = '';
    this.chosenRoute.set(null); // back to the recommended route
    this.driverPosition.set(L.latLng(position.lat, position.lng)); // new object → triggers a re-plan
  }

  private updateNav(): void {
    const route = this.route();
    if (!route || !this.active()) {
      this.nav.set(null);
      return;
    }
    const left = route.length - this.travelled;
    const next = route.instructions.find((i) => i.index > this.seg);
    if (next) {
      const distance = route.cum[Math.min(next.index, route.cum.length - 1)] - this.travelled;
      this.nav.set({ meters: distance, text: next.text, turn: toTurn(next.modifier) });
    } else {
      this.nav.set({ meters: left, text: null, turn: 'straight' });
    }
    const mps = this.speedKmh() / 3.6;
    this.info.set({ key: 'trip.progress', params: { km: this.i18n.number(left / 1000, 2), min: Math.ceil(left / mps / 60) } });
  }
}

/** How far along `route` a place lies (for putting stops in driving order). */
function stopDistance(route: PlannedRoute, place: { lat: number; lng: number }): number {
  let best = 0;
  let bestDistance = Infinity;
  route.path.forEach((p, i) => {
    const d = p.distanceTo([place.lat, place.lng]);
    if (d < bestDistance) {
      bestDistance = d;
      best = route.cum[i];
    }
  });
  return best;
}

/** Expected arrival per stop, from the distance along the route (+ a few minutes at every earlier stop). */
function withArrivalTimes(route: PlannedRoute, start: Date): PlannedRoute {
  return {
    ...route,
    stops: route.stops.map((stop, i) => ({ ...stop, eta: new Date(arrivalTime(start, stop.at, 1).getTime() + i * STOP_MINUTES * 60_000) })),
  };
}

function toTurn(modifier?: string): Turn {
  if (/left/i.test(modifier ?? '')) return 'left';
  if (/right/i.test(modifier ?? '')) return 'right';
  return 'straight';
}
