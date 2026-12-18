import type { LatLng } from 'leaflet';
import type { Message } from '../../core/i18n/translations';

export type EventCategory = 'concert' | 'sports' | 'culture' | 'nightlife' | 'fair';
export type AreaKind = 'station' | 'nightlife' | 'shopping';
export type DemandLevel = 'high' | 'busy' | 'mod';
export type MapLayer = 'heat' | 'events' | 'route' | 'ai';
/** Base map style: dark (default) or light with coloured water, parks, streets and buildings. */
export type MapTheme = 'dark' | 'light';
export type LayerVisibility = Record<MapLayer, boolean>;

export interface Venue {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

export interface CityEvent {
  id: number;
  /** Id in the database, to star the event. Demo events have none. */
  dbId?: string;
  name: string;
  venue: Venue;
  category: EventCategory;
  /** Expected number of visitors. */
  attendance: number;
  start: Date;
  end: Date;
}

/** A permanently busy area (station, nightlife, shopping street). */
export interface BusyArea {
  id: string;
  name: string;
  lat: number;
  lng: number;
  kind: AreaKind;
  /** Peak demand, 0..1. */
  weight: number;
  /** Radius in metres. */
  spread: number;
}

/** Demand at one place at one moment (output of the demand model). */
export interface Hotspot {
  id: string;
  name: string;
  lat: number;
  lng: number;
  spread: number;
  /** Roughly 0..1.3; ≥ 0.75 is high demand. */
  intensity: number;
  /** Why it is busy, translated in the UI ("Train arrivals", "Concert · ends 23:00"). */
  reason: Message;
  eventId?: number;
  /** As a stop of a route: when the driver is expected to get there (demand and reason are for that moment). */
  eta?: Date;
}

/** Something the driver can search for on the map. */
export interface Place {
  name: string;
  lat: number;
  lng: number;
  venueId?: string;
}

export interface RouteStop extends Hotspot {
  /** Distance along the route in metres. */
  at: number;
  done: boolean;
}

export interface RouteInstruction {
  /** Index in `PlannedRoute.path` where the manoeuvre happens. */
  index: number;
  /** Turn instruction from OSRM, already in the chosen language. */
  text: string;
  modifier?: string;
}

export interface PlannedRoute {
  path: LatLng[];
  /** Cumulative distance in metres at every point of `path`. */
  cum: number[];
  /** Total length in metres. */
  length: number;
  instructions: RouteInstruction[];
  stops: RouteStop[];
  /** True when the routing service could not be reached. */
  straightLine: boolean;
}

/** Ask the map to show a place (and optionally open the event's popup). */
export interface MapFocus {
  lat: number;
  lng: number;
  eventId?: number;
  openPopup: boolean;
}
