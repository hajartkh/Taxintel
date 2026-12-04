import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { CityEvent } from '../models/home.models';
import { CityDataService } from './city-data.service';

describe('CityDataService', () => {
  it('gives every event its own id, also when the database ids look alike', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const dbIds = ['6b12dc345746690e3c65107a', '6b12dc345746690e3c65107b', '6b12dc345746690e3c65107c'];
    let events: CityEvent[] = [];
    TestBed.inject(CityDataService).getEvents().subscribe((e) => (events = e));
    TestBed.inject(HttpTestingController).expectOne('/api/events').flush(
      dbIds.map((_id) => ({
        _id,
        title: 'Concert',
        category: 'concert',
        startsAt: '2026-12-05T18:30:00Z',
        venue: { name: 'Lotto Arena', location: { coordinates: [4.44, 51.23] } },
      })),
    );
    expect(new Set(events.map((e) => e.id)).size).toBe(3);
    expect(events.map((e) => e.dbId)).toEqual(dbIds);
  });
});
