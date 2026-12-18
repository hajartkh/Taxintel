import * as L from 'leaflet';
import { atTime } from '../../shared/utils/time';
import { computeHotspots } from '../logic/demand-model';
import { CityEvent, PlannedRoute } from '../models/home.models';
import { RoutePlannerService } from './route-planner.service';

const day = new Date(2026, 9, 30); // Friday 30 October 2026
const next = new Date(2026, 9, 31);
const driver = L.latLng(51.2108, 4.4128);

/** Close to the driver, but only busy when it ends at 02:45. */
const lateParty: CityEvent = {
  id: 1,
  name: 'Late party',
  venue: { id: 'opera', name: 'Opera Antwerpen', lat: 51.2163, lng: 4.4137 },
  category: 'nightlife',
  attendance: 15000,
  start: atTime(day, '23:00'),
  end: atTime(next, '02:45'),
};
/** Further away, but its crowd comes out at 01:00. */
const concert: CityEvent = {
  id: 2,
  name: 'Concert',
  venue: { id: 'sportpaleis', name: 'Sportpaleis', lat: 51.2297, lng: 4.4415 },
  category: 'concert',
  attendance: 15000,
  start: atTime(day, '21:45'),
  end: atTime(next, '00:45'),
};

describe('RoutePlannerService.pickStops', () => {
  const planner = new RoutePlannerService();
  const demandAt = (time: Date) => computeHotspots(time, [], [lateParty, concert]);

  it('judges a place by how busy it is when the driver gets there, not by how close it is', () => {
    const stops = planner.pickStops(driver, atTime(next, '00:50'), demandAt);
    expect(stops[0]?.name).toBe('Sportpaleis');
    expect(stops.map((s) => s.name)).not.toContain('Opera Antwerpen'); // still quiet at 01:00
  });

  it('gives every stop an arrival time after the departure', () => {
    const start = atTime(next, '00:50');
    const stops = planner.pickStops(driver, start, demandAt);
    expect(stops.length).toBeGreaterThan(0);
    let previous = start.getTime();
    for (const stop of stops) {
      expect(stop.eta!.getTime()).toBeGreaterThan(previous);
      previous = stop.eta!.getTime();
    }
  });

  it('picks the late party once the driver leaves close to its end', () => {
    const stops = planner.pickStops(driver, atTime(next, '02:50'), demandAt);
    expect(stops[0]?.name).toBe('Opera Antwerpen');
  });

  it('still suggests at most two places in quiet hours', () => {
    const stops = planner.pickStops(driver, atTime(day, '10:00'), (time) => computeHotspots(time, [], [concert, lateParty]));
    expect(stops.length).toBeLessThanOrEqual(2);
  });
});

describe('RoutePlannerService.passedHotspots', () => {
  const planner = new RoutePlannerService();

  /** Straight route from `a` to `b` in 50 steps. */
  function straightRoute(a: L.LatLng, b: L.LatLng): PlannedRoute {
    const path = Array.from({ length: 51 }, (_, i) => L.latLng(a.lat + ((b.lat - a.lat) * i) / 50, a.lng + ((b.lng - a.lng) * i) / 50));
    const cum = [0];
    for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + path[i - 1].distanceTo(path[i]));
    const end = path[path.length - 1];
    return {
      path,
      cum,
      length: cum[cum.length - 1],
      instructions: [],
      stops: [{ id: 'end', name: 'End', lat: end.lat, lng: end.lng, spread: 0, intensity: 1, reason: { key: 'reason.station' }, at: cum[cum.length - 1], done: false }],
      straightLine: false,
    };
  }

  it('finds a busy place the route drives right past', () => {
    const route = straightRoute(driver, L.latLng(51.2420, 4.4600)); // passes the Sportpaleis
    const passed = planner.passedHotspots(route, atTime(next, '00:50'), (time) => computeHotspots(time, [], [concert]));
    expect(passed.map((p) => p.name)).toContain('Sportpaleis');
  });

  it('ignores a place that is quiet when the driver passes it', () => {
    const route = straightRoute(driver, L.latLng(51.2420, 4.4600));
    const passed = planner.passedHotspots(route, atTime(day, '12:00'), (time) => computeHotspots(time, [], [concert]));
    expect(passed.length).toBe(0);
  });
});
