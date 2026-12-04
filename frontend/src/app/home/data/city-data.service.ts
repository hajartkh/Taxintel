import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, shareReplay, tap } from 'rxjs';
import { startOfDay } from '../../shared/utils/time';
import { BusyArea, CityEvent, Venue } from '../models/home.models';
import { buildMockEvents } from './mock-city-data';

interface EventDto {
  _id: string;
  title: string;
  category: string;
  startsAt: string;
  endsAt?: string;
  expectedAttendance?: number;
  venue: { name: string; location: { coordinates: [number, number] } };
}

interface StationDto {
  externalId: string;
  name: string;
  location: { coordinates: [number, number] };
}

const STATION_BASE_WEIGHT = 0.05;
const STATION_SPREAD_M = 250;

function mapCategory(category: string): CityEvent['category'] {
  if (category === 'concert') return 'concert';
  if (category === 'sport') return 'sports';
  if (category === 'festival' || category === 'fair') return 'fair';
  if (category === 'nightlife' || category === 'dans') return 'nightlife';
  return 'culture';
}

function venueId(name: string, lat: number, lng: number): string {
  return `${name.trim().toLocaleLowerCase()}|${lat.toFixed(5)}|${lng.toFixed(5)}`;
}

/**
 * Data source for the home page.
 * Returns mock data only when the backend event endpoint is unavailable.
 */
@Injectable({ providedIn: 'root' })
export class CityDataService {
  private readonly http = inject(HttpClient);
  readonly busyAreasError = signal(false);

  private readonly events$ = this.http.get<EventDto[]>('/api/events').pipe(
    map((events) => events.map((event) => {
      const [lng, lat] = event.venue.location.coordinates;
      return {
        id: Number.parseInt(event._id.slice(-6).replace(/\D/g, '') || '0', 10) || 0,
        name: event.title,
        venue: {
          id: venueId(event.venue.name, lat, lng),
          name: event.venue.name,
          lat,
          lng,
        },
        category: mapCategory(event.category),
        attendance: event.expectedAttendance ?? 300,
        start: new Date(event.startsAt),
        end: new Date(event.endsAt || event.startsAt),
      };
    })),
    catchError(() => of(buildMockEvents(startOfDay(new Date())))),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  getEvents(): Observable<CityEvent[]> {
    return this.events$;
  }

  getBusyAreas(): Observable<BusyArea[]> {
    return this.http.get<StationDto[]>('/ai/irail/stations', { params: { tracked: 'true' } }).pipe(
      map((stations) => stations.map((station) => {
        const [lng, lat] = station.location.coordinates;
        return {
          id: station.externalId,
          name: station.name,
          lat,
          lng,
          kind: 'station' as const,
          weight: STATION_BASE_WEIGHT,
          spread: STATION_SPREAD_M,
        };
      })),
      tap(() => this.busyAreasError.set(false)),
      catchError((error: unknown) => {
        this.busyAreasError.set(true);
        console.error('Failed to load tracked iRail stations', error);
        return of([]);
      }),
    );
  }

  getVenues(): Observable<Venue[]> {
    return this.events$.pipe(
      map((events) => [...new Map(events.map((event) => [event.venue.id, event.venue])).values()]),
    );
  }
}
