import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, catchError, map, of } from 'rxjs';
import { startOfDay } from '../../shared/utils/time';
import { BusyArea, CityEvent, Venue } from '../models/home.models';
import { MOCK_BUSY_AREAS, MOCK_VENUES, buildMockEvents } from './mock-city-data';

function mapCategory(category: string): CityEvent['category'] {
  if (category === 'concert') return 'concert';
  if (category === 'sport') return 'sports';
  if (category === 'festival' || category === 'fair') return 'fair';
  if (category === 'nightlife' || category === 'dans') return 'nightlife';
  return 'culture';
}

/**
 * Data source for the home page.
 * Returns mock data only when the backend event endpoint is unavailable.
 */
@Injectable({ providedIn: 'root' })
export class CityDataService {
  private readonly http = inject(HttpClient);

  getEvents(): Observable<CityEvent[]> {
    return this.http.get<Array<{
      _id: string;
      title: string;
      category: string;
      startsAt: string;
      endsAt?: string;
      expectedAttendance?: number;
      venue: { name: string; location: { coordinates: [number, number] } };
    }>>('/api/events').pipe(
      map((events) => events.map((event, index) => ({
        id: index + 1, // only has to be unique within this list; dbId is the lasting id
        dbId: event._id,
        name: event.title,
        venue: {
          id: event._id,
          name: event.venue.name,
          lat: event.venue.location.coordinates[1],
          lng: event.venue.location.coordinates[0],
        },
        category: mapCategory(event.category),
        attendance: event.expectedAttendance ?? 300,
        start: new Date(event.startsAt),
        end: new Date(event.endsAt || event.startsAt),
      }))),
      catchError(() => of(buildMockEvents(startOfDay(new Date())))),
    );
  }

  getBusyAreas(): Observable<BusyArea[]> {
    return of(MOCK_BUSY_AREAS);
  }

  getVenues(): Observable<Venue[]> {
    return of(Object.values(MOCK_VENUES));
  }
}
