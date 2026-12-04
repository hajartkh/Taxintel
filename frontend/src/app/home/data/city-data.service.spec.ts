import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, forkJoin } from 'rxjs';
import { CityDataService } from './city-data.service';

const EVENT = {
  title: 'Concert',
  category: 'concert',
  startsAt: '2026-12-05T18:30:00Z',
  venue: { name: 'Lotto Arena', location: { coordinates: [4.44, 51.23] } },
};

describe('CityDataService', () => {
  let service: CityDataService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CityDataService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('derives unique venues from the shared Express events response', async () => {
    const result = firstValueFrom(forkJoin({
      events: service.getEvents(),
      venues: service.getVenues(),
    }));

    const request = http.expectOne('/api/events');
    request.flush([
      {
        _id: '001',
        title: 'First event',
        category: 'concert',
        startsAt: '2026-12-10T18:00:00Z',
        venue: { name: 'The venue', location: { type: 'Point', coordinates: [4.4, 51.2] } },
      },
      {
        _id: '002',
        title: 'Second event',
        category: 'concert',
        startsAt: '2026-12-11T18:00:00Z',
        venue: { name: 'The venue', location: { type: 'Point', coordinates: [4.4, 51.2] } },
      },
    ]);

    const value = await result;
    expect(value.events.length).toBe(2);
    expect(value.venues.length).toBe(1);
    expect(value.events[0].venue.id).toBe(value.venues[0].id);
  });

  it('gives every event its own id, also when the database ids look alike', async () => {
    const dbIds = ['6b12dc345746690e3c65107a', '6b12dc345746690e3c65107b', '6b12dc345746690e3c65107c'];
    const result = firstValueFrom(service.getEvents());
    http.expectOne('/api/events').flush(dbIds.map((_id) => ({ ...EVENT, _id })));
    const events = await result;
    expect(new Set(events.map((e) => e.id)).size).toBe(3);
    expect(events.map((e) => e.dbId)).toEqual(dbIds);
  });

  it('asks the backend again after a failure', async () => {
    const failed = firstValueFrom(service.getEvents());
    http.expectOne('/api/events').flush(null, { status: 401, statusText: 'Unauthorized' });
    await failed; // demo events
    const retried = firstValueFrom(service.getEvents());
    http.expectOne('/api/events').flush([{ ...EVENT, _id: '001' }]);
    expect((await retried).map((e) => e.dbId)).toEqual(['001']);
  });

  it('maps tracked iRail stations to station busy areas', async () => {
    const result = firstValueFrom(service.getBusyAreas());
    const request = http.expectOne((req) =>
      req.url === '/ai/irail/stations' && req.params.get('tracked') === 'true',
    );
    request.flush([
      {
        externalId: 'BE.NMBS.008821006',
        name: 'Antwerpen-Centraal',
        location: { type: 'Point', coordinates: [4.421, 51.2172] },
      },
    ]);

    await expectAsync(result).toBeResolvedTo([
      {
        id: 'BE.NMBS.008821006',
        name: 'Antwerpen-Centraal',
        lat: 51.2172,
        lng: 4.421,
        kind: 'station',
        weight: 0.05,
        spread: 250,
      },
    ]);
    expect(service.busyAreasError()).toBeFalse();
  });
});
