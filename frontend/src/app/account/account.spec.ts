import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { DriverService } from '../core/driver.service';
import { I18nService } from '../core/i18n/i18n.service';
import { FavoritesService } from '../favorites/favorites.service';
import { AccountComponent } from './account.component';

const DAY = 86_400_000;
const event = (id: string, days: number) => ({
  _id: id,
  title: `Event ${id}`,
  startsAt: new Date(Date.now() + days * DAY).toISOString(),
  venue: { name: 'Sportpaleis' },
});
const ROUTE = { _id: 'r1', name: 'Evening round', stops: [{ name: 'Central Station', lat: 51.2, lng: 4.4 }] };

describe('Account page', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;
  let favorites: FavoritesService;

  const page = () => harness.routeNativeElement as HTMLElement;
  const names = () => Array.from(page().querySelectorAll('div.name')).map((e) => e.textContent);
  const star = (name: string) => page().querySelector<HTMLButtonElement>(`[aria-label="Favourite: ${name}"]`)!;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.inject(I18nService).lang.set('en');
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(DriverService).signIn('sam@example.com', 'x').subscribe();
    http.expectOne('/api/auth/login').flush({ driver: { email: 'sam@example.com', displayName: 'Sam Peeters' } });
    harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/account', AccountComponent);
    favorites = TestBed.inject(FavoritesService);
    TestBed.flushEffects();
  });
  afterEach(() => http.verify());

  function load(): void {
    http.expectOne('/api/favorites').flush({ events: [event('past', -3), event('later', 9), event('soon', 1)], routes: [ROUTE] });
    harness.detectChanges();
  }

  it('lists upcoming events first and marks past ones', () => {
    load();
    expect(names()).toEqual(['Event soon', 'Event later', 'Event past']);
    expect(page().querySelectorAll('li.past').length).toBe(1);
  });

  it('removes an event when its star is clicked', () => {
    load();
    star('Event soon').click();
    const request = http.expectOne('/api/favorites/events/soon');
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    harness.detectChanges();
    expect(names()).toEqual(['Event later', 'Event past']);
  });

  it('renames a route, but not to an empty name', () => {
    load();
    const input = page().querySelector('input')!;
    input.value = '  ';
    input.dispatchEvent(new Event('change'));
    expect(input.value).toBe('Evening round');
    input.value = 'Friday';
    input.dispatchEvent(new Event('change'));
    http.expectOne('/api/favorites/routes/r1').flush({ name: 'Friday' });
    expect(favorites.routes()[0].name).toBe('Friday');
  });

  it('opens a route on the home page', () => {
    load();
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    page().querySelector<HTMLButtonElement>('.show')!.click();
    expect(favorites.chosenRoute()).toEqual(ROUTE);
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('saves a route once on a double click', () => {
    load();
    favorites.saveRoute('New', ROUTE.stops);
    favorites.saveRoute('New', ROUTE.stops);
    http.expectOne('/api/favorites/routes').flush({ ...ROUTE, _id: 'r2', name: 'New' });
    expect(favorites.routes().map((r) => r._id)).toEqual(['r2', 'r1']);
  });

  it('offers to try again when loading fails', () => {
    http.expectOne('/api/favorites').flush(null, { status: 500, statusText: 'Error' });
    harness.detectChanges();
    page().querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    load();
    expect(page().querySelector('[role=alert]')).toBeNull();
    expect(names().length).toBe(3);
  });

  it('shows on the star that saving failed and recovers on the next click', () => {
    load();
    star('Event soon').click();
    http.expectOne('/api/favorites/events/soon').flush(null, { status: 404, statusText: 'Not Found' });
    harness.detectChanges();
    expect(star('Event soon').classList).toContain('failed');
    star('Event soon').click();
    http.expectOne('/api/favorites/events/soon').flush(null);
    load();
    expect(star('Event later').classList).not.toContain('failed');
  });

  it('forgets everything when the driver signs out', () => {
    load();
    favorites.chosenRoute.set(ROUTE);
    TestBed.inject(DriverService).sessionEnded();
    TestBed.flushEffects();
    expect([favorites.events(), favorites.routes(), favorites.chosenRoute()]).toEqual([[], [], null]);
  });
});
