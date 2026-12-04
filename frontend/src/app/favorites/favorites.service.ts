import { HttpClient } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import { DriverService } from '../core/driver.service';

export interface FavoriteEvent {
  _id: string;
  title: string;
  startsAt: string;
  endsAt?: string;
  venue: { name: string };
}

export interface SavedStop {
  name: string;
  lat: number;
  lng: number;
}

/** Only the stops: the way there is planned from wherever the driver is. */
export interface SavedRoute {
  _id: string;
  name: string;
  stops: SavedStop[];
}

const stopsKey = (stops: SavedStop[]): string => stops.map((s) => `${s.lat},${s.lng}`).join('|');

/** Starred events and routes of the signed-in driver. */
@Injectable({ providedIn: 'root' })
export class FavoritesService {
  private readonly http = inject(HttpClient);

  readonly events = signal<FavoriteEvent[]>([]);
  readonly routes = signal<SavedRoute[]>([]);
  readonly status = signal<'loading' | 'ready' | 'failed'>('loading');
  /** Saved route to show on the home page instead of the recommended one. */
  readonly chosenRoute = signal<SavedRoute | null>(null);

  readonly eventIds = computed(() => new Set(this.events().map((e) => e._id)));
  private savingRoute = false;

  constructor() {
    const { signedIn } = inject(DriverService);
    effect(
      (onCleanup) => {
        if (signedIn()) {
          const request = untracked(() => this.load());
          onCleanup(() => request.unsubscribe());
        } else {
          // The next driver on this device must not see these.
          this.events.set([]);
          this.routes.set([]);
          this.chosenRoute.set(null);
        }
      },
      { allowSignalWrites: true },
    );
  }

  load(): Subscription {
    this.status.set('loading');
    return this.send(this.http.get<{ events: FavoriteEvent[]; routes: SavedRoute[] }>('/api/favorites'), (favorites) => {
      this.events.set(favorites.events);
      this.routes.set(favorites.routes);
      this.status.set('ready');
    });
  }

  toggleEvent(id: string): void {
    const url = `/api/favorites/events/${id}`;
    const others = () => this.events().filter((e) => e._id !== id);
    if (this.eventIds().has(id)) this.send(this.http.delete(url), () => this.events.set(others()));
    else this.send(this.http.put<FavoriteEvent>(url, {}), (event) => this.events.set([...others(), event]));
  }

  findRoute(stops: SavedStop[]): SavedRoute | undefined {
    const key = stopsKey(stops);
    return this.routes().find((r) => stopsKey(r.stops) === key);
  }

  saveRoute(name: string, stops: SavedStop[]): void {
    if (this.savingRoute) return; // a double click would save it twice
    this.savingRoute = true;
    this.send(this.http.post<SavedRoute>('/api/favorites/routes', { name, stops }), (route) =>
      this.routes.update((routes) => [route, ...routes]),
    ).add(() => (this.savingRoute = false));
  }

  renameRoute(id: string, name: string): void {
    this.send(this.http.patch<{ name: string }>(`/api/favorites/routes/${id}`, { name }), (saved) =>
      this.routes.update((routes) => routes.map((r) => (r._id === id ? { ...r, name: saved.name } : r))),
    );
  }

  removeRoute(id: string): void {
    this.send(this.http.delete(`/api/favorites/routes/${id}`), () =>
      this.routes.update((routes) => routes.filter((r) => r._id !== id)),
    );
  }

  private send<T>(request: Observable<T>, done: (answer: T) => void): Subscription {
    return request.subscribe({
      next: (answer) => {
        done(answer);
        if (this.status() === 'failed') this.load(); // it works again: get what was missed
      },
      error: () => this.status.set('failed'),
    });
  }
}
