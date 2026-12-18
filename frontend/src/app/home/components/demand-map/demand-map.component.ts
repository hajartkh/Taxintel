import { DOCUMENT } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  NgZone,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import * as L from 'leaflet';
import '../../../shared/leaflet/leaflet-plugins'; // adds L.heatLayer
import { SmoothHeatLayer } from '../../../shared/leaflet/smooth-heat-layer';
import { I18nService, TranslationKey } from '../../../core/i18n/i18n.service';
import { bearing } from '../../../shared/utils/geo';
import { formatTime } from '../../../shared/utils/time';
import { AiHotspotResult } from '../../data/ai-hotspots.service';
import { HOME_CONFIG } from '../../home.config';
import { clusterHotspots, demandLevel, eventIntensity, eventSize, peakPickupTime } from '../../logic/demand-model';
import { toHeatPoints } from '../../logic/heat-points';
import { CityEvent, EventCategory, Hotspot, MapFocus, MapTheme, PlannedRoute } from '../../models/home.models';
import { ToastService } from '../../services/toast.service';
import { TripFrame, TripService } from '../../services/trip.service';
import { HomeStore } from '../../state/home.store';
import { DriveControlsComponent } from '../drive-controls/drive-controls.component';
import { ForecastCardComponent } from '../forecast-card/forecast-card.component';
import { MapLegendComponent } from '../map-legend/map-legend.component';
import { MapToolbarComponent } from '../map-toolbar/map-toolbar.component';
import { NavBannerComponent } from '../nav-banner/nav-banner.component';
import { ToastComponent } from '../toast/toast.component';

// Basemaps (no API keys needed), each with a fallback if its tiles cannot be loaded:
//   dark  (default): Esri Dark Gray + street names  → fallback: OpenStreetMap darkened with a CSS filter
//   light:           OpenStreetMap standard (blue water, green parks, white streets, buildings)
//                    → fallback: Esri World Street Map
const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services/';
const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const ESRI_ATTRIBUTION = 'Tiles &copy; Esri, HERE, Garmin, &copy; OpenStreetMap contributors';

/** Route line per theme: a soft glow on dark maps, a black casing for contrast on light maps. */
const ROUTE_CASING: Record<MapTheme, L.PolylineOptions> = {
  dark: { color: '#ffd400', weight: 16, opacity: 0.16 },
  light: { color: '#111111', weight: 10, opacity: 0.85 },
};

/** A GPS position further than this from Antwerp is not used (the app only covers Antwerp). */
const GPS_MAX_DISTANCE_M = 40_000;

/** AI hotspots (backend model): smooth heat, transparent at the edge and red in the centre. */
const AI_GRADIENT = { 0.15: '#ffe066', 0.4: '#ffb000', 0.65: '#ff6a00', 0.85: '#ff2a00', 1: '#d10000' };
/** Heat radius in metres around every cell centre (cells are ~300 m apart, so neighbours blend). */
const AI_RADIUS_M = 300;

const HEAT_GRADIENT = { 0.1: '#4a3a00', 0.3: '#ffd400', 0.5: '#ffa800', 0.7: '#ff6a00', 0.9: '#ff2a2a' };

const CATEGORY_ICON: Record<EventCategory, string> = {
  concert: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  sports: '<circle cx="12" cy="12" r="9"/><path d="m12 7 4 3-1.5 5h-5L8 10Z"/>',
  culture: '<path d="M3 9a3 3 0 0 0 0 6v4h18v-4a3 3 0 0 0 0-6V5H3Z"/><path d="M13 5v2M13 17v2M13 11v2"/>',
  nightlife: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/>',
  fair: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1"/>',
};

/**
 * Leaflet map with the demand heatmap, events, the recommended route and the driver.
 * Leaflet runs outside the Angular zone; the map follows the store and trip signals through effects.
 */
@Component({
  selector: 'app-demand-map',
  standalone: true,
  imports: [MapToolbarComponent, ForecastCardComponent, NavBannerComponent, MapLegendComponent, DriveControlsComponent, ToastComponent],
  templateUrl: './demand-map.component.html',
  styleUrl: './demand-map.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '[class.fullscreen]': 'fullscreen()',
    '[class.driving]': 'trip.active()',
    '(document:fullscreenchange)': 'onFullscreenChange()',
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class DemandMapComponent implements AfterViewInit {
  private readonly store = inject(HomeStore);
  readonly trip = inject(TripService);
  private readonly toast = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly zone = inject(NgZone);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  private readonly mapEl = viewChild.required<ElementRef<HTMLDivElement>>('map');
  private readonly toolbar = viewChild.required(MapToolbarComponent);

  readonly fullscreen = signal(false);

  private map!: L.Map;
  private heat!: L.HeatLayer;
  private aiHeat!: SmoothHeatLayer;
  private car!: L.Marker;
  private surge!: L.Marker;
  private routeGlow!: L.Polyline;
  private routeLine!: L.Polyline;
  /** The part of the route after the next stop: dashed, so it is clear what comes first. */
  private routeLater!: L.Polyline;
  private readonly arrowLayer = L.layerGroup();
  private readonly areaLabels = L.layerGroup();
  private readonly eventLayer = L.layerGroup();
  private readonly routeLayer = L.layerGroup();
  private readonly stopLayer = L.layerGroup();
  private readonly eventMarkers = new Map<number, L.Marker>();
  private baseLayers: L.TileLayer[] = [];
  private hasFitted = false;
  private forecastWasOpen = false;
  private popupOpen = false;

  ngAfterViewInit(): void {
    // Outside the zone: Leaflet's many DOM events must not trigger change detection.
    this.zone.runOutsideAngular(() => this.createMap());
    this.bindState();
    this.destroyRef.onDestroy(() => this.map.remove());
  }

  // ---------- Toolbar actions ----------
  /**
   * "My position": the real GPS position when the device gives one (and it lies in the Antwerp area);
   * otherwise the simulated position, with a message why.
   */
  locate(): void {
    const fallback = (key: TranslationKey) => {
      this.toast.show(this.i18n.t(key), 4500);
      this.map.flyTo(this.trip.currentPosition(), 15, { duration: 0.6 });
    };
    if (this.trip.active()) {
      this.map.flyTo(this.trip.currentPosition(), 15, { duration: 0.6 }); // the trip is simulated
      return;
    }
    if (!('geolocation' in navigator)) {
      fallback('gps.unavailable');
      return;
    }
    this.toast.show(this.i18n.t('gps.searching'));
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        this.zone.run(() => {
          const here = L.latLng(coords.latitude, coords.longitude);
          if (here.distanceTo([HOME_CONFIG.mapCenter.lat, HOME_CONFIG.mapCenter.lng]) > GPS_MAX_DISTANCE_M) {
            fallback('gps.outside');
            return;
          }
          this.trip.moveDriver(here);
          this.toast.show(this.i18n.t('gps.found'));
          this.map.flyTo(here, 15, { duration: 0.6 });
        }),
      (error) => this.zone.run(() => fallback(error.code === error.PERMISSION_DENIED ? 'gps.denied' : 'gps.unavailable')),
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 },
    );
  }

  search(query: string): void {
    const q = query.toLowerCase();
    const places = this.store.places();
    const place = places.find((p) => p.name.toLowerCase() === q) ?? places.find((p) => p.name.toLowerCase().includes(q));
    if (!place) {
      this.toast.show(this.i18n.t('toast.noMatch'));
      return;
    }
    this.toolbar().closeSearch();
    this.map.flyTo([place.lat, place.lng], 15, { duration: 0.8 });
    if (place.venueId) {
      const ev = this.store.dayEvents().find((e) => e.venue.id === place.venueId);
      if (ev) setTimeout(() => this.eventMarkers.get(ev.id)?.openPopup(), 850);
      else this.toast.show(this.i18n.t('toast.noEvents', { name: place.name }));
    }
  }

  toggleFullscreen(): void {
    if (this.document.fullscreenElement) {
      void this.document.exitFullscreen();
    } else if (this.fullscreen()) {
      this.setFullscreen(false); // CSS-only mode (e.g. iPhone, no Fullscreen API)
    } else {
      this.setFullscreen(true);
      this.host.nativeElement.requestFullscreen?.().catch(() => undefined);
    }
  }

  onFullscreenChange(): void {
    if (!this.document.fullscreenElement && this.fullscreen()) this.setFullscreen(false);
  }

  onEscape(): void {
    const toolbar = this.toolbar();
    if (toolbar.filterOpen() || toolbar.searchOpen()) return; // Escape first closes that menu (see the toolbar)
    if (!this.fullscreen()) return;
    if (this.document.fullscreenElement) void this.document.exitFullscreen(); // onFullscreenChange does the rest
    else this.setFullscreen(false);
  }

  /** A menu of the toolbar or the top bar is open (a click on the map then only closes it). */
  private menuOpen(): boolean {
    const toolbar = this.toolbar();
    return toolbar.filterOpen() || toolbar.searchOpen() || !!this.document.querySelector('app-top-bar [aria-expanded="true"]');
  }

  /** Slide the map a bit when the layer menu opens on top of the driver. */
  private keepDriverVisible(): void {
    const menu = this.host.nativeElement.querySelector('app-map-layers-menu');
    if (!menu) return;
    const box = this.mapEl().nativeElement.getBoundingClientRect();
    const r = menu.getBoundingClientRect();
    const rect = { left: r.left - box.left - 30, right: r.right - box.left + 30, top: r.top - box.top - 30, bottom: r.bottom - box.top + 30 };
    const p = this.map.latLngToContainerPoint(this.trip.currentPosition());
    if (p.x < rect.left || p.x > rect.right || p.y < rect.top || p.y > rect.bottom) return;
    const toRight = rect.right - p.x; // move the map right, so the driver comes out on the right of the menu
    const down = rect.bottom - p.y; // or down, below it
    const fitsRight = rect.right < box.width - 30;
    this.map.panBy(fitsRight && toRight <= down ? [-toRight, 0] : [0, -down]);
  }

  private setFullscreen(on: boolean): void {
    this.fullscreen.set(on);
    setTimeout(() => this.map.invalidateSize(), 60);
  }

  // ---------- Setup ----------
  private createMap(): void {
    const { mapCenter, mapZoom } = HOME_CONFIG;
    const map = (this.map = L.map(this.mapEl().nativeElement, { zoomControl: false }).setView(mapCenter, mapZoom));
    map.createPane('streetNames').style.zIndex = '420'; // street names above the heatmap
    map.createPane('labelPane').style.zIndex = '440';
    map.createPane('routePane').style.zIndex = '450';
    map.createPane('stopPane').style.zIndex = '650'; // numbered stops above event pins
    map.getPane('streetNames')!.style.pointerEvents = 'none';
    map.getPane('labelPane')!.style.pointerEvents = 'none';

    L.control.zoom({ position: 'bottomleft' }).addTo(map);

    this.heat = L.heatLayer([], { radius: 36, blur: 28, maxZoom: 14, max: 1, minOpacity: 0.04, gradient: HEAT_GRADIENT }).addTo(map);
    // Own layer (radial gradients): stays soft when zoomed in, radius in metres (not pixels)
    this.aiHeat = new SmoothHeatLayer({ radiusM: AI_RADIUS_M * 1.8, gradient: AI_GRADIENT, max: 0.9 });
    this.surge = L.marker(mapCenter, { pane: 'labelPane', interactive: false });

    this.routeGlow = L.polyline([], { pane: 'routePane', ...ROUTE_CASING.dark, interactive: false });
    this.routeLine = L.polyline([], { pane: 'routePane', color: '#ffd400', weight: 5, opacity: 0.95, lineJoin: 'round', interactive: false });
    this.routeLater = L.polyline([], { pane: 'routePane', color: '#ffd400', weight: 4, opacity: 0.6, dashArray: '2 10', lineCap: 'round', interactive: false });
    this.routeLayer
      .addLayer(this.routeLater)
      .addLayer(this.routeGlow)
      .addLayer(this.routeLine)
      .addLayer(this.arrowLayer)
      .addLayer(this.stopLayer)
      .addTo(map);
    this.eventLayer.addTo(map);
    this.areaLabels.addTo(map);

    this.car = L.marker(this.trip.driverPosition(), {
      icon: L.divIcon({
        className: '',
        html: `<div class="tx-driver"><span class="tx-driver-pulse"></span><div class="tx-driver-dot">
                 <svg width="14" height="14" viewBox="0 0 24 24"><path d="M12 2 20 21 12 16.5 4 21Z" fill="#000"/></svg>
               </div></div>`,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
      }),
      zIndexOffset: 1000,
      interactive: false,
    }).addTo(map);

    map.on('zoomend', () => {
      this.scaleHeat();
      this.drawPath(this.trip.remainingPath(), this.trip.route()); // arrow spacing follows the zoom
    });
    this.scaleHeat();

    // Click the map = simulated GPS: move the driver there.
    // Not when the click only closes something (a menu, the search field or a popup).
    let closingClick = false;
    map.on('preclick', () => (closingClick = this.popupOpen || this.menuOpen()));
    map.on('click', (e: L.LeafletMouseEvent) => {
      if (closingClick) return;
      this.zone.run(() => this.trip.moveDriver(e.latlng));
    });

    // Slide the forecast away while an event popup is open, then bring it back.
    // Deferred: a popup can also close while an effect redraws the markers, and effects may not write signals.
    map.on('popupopen', () => (this.popupOpen = true));
    map.on('popupclose', () => (this.popupOpen = false));
    map.on('popupopen', () =>
      queueMicrotask(() =>
        this.zone.run(() => {
          this.forecastWasOpen = this.store.forecastOpen();
          this.store.forecastOpen.set(false);
        }),
      ),
    );
    map.on('popupclose', () =>
      queueMicrotask(() =>
        this.zone.run(() => {
          if (this.forecastWasOpen) this.store.forecastOpen.set(true);
          this.forecastWasOpen = false;
        }),
      ),
    );
  }

  /** Swap the base map for the chosen theme. */
  private applyTheme(theme: MapTheme): void {
    const el = this.mapEl().nativeElement;
    el.classList.toggle('theme-light', theme === 'light');
    el.classList.remove('osm-dark');
    this.routeGlow.setStyle(ROUTE_CASING[theme]);

    const esriOptions = { maxZoom: 19, maxNativeZoom: 16 };
    if (theme === 'dark') {
      this.setBaseLayers(
        [
          L.tileLayer(`${ESRI}Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, { ...esriOptions, attribution: ESRI_ATTRIBUTION }),
          L.tileLayer(`${ESRI}Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, { ...esriOptions, pane: 'streetNames', opacity: 0.8 }),
        ],
        () => {
          el.classList.add('osm-dark');
          return [L.tileLayer(OSM_TILES, { maxZoom: 19, attribution: OSM_ATTRIBUTION })];
        },
      );
    } else {
      this.setBaseLayers([L.tileLayer(OSM_TILES, { maxZoom: 19, attribution: OSM_ATTRIBUTION })], () => [
        L.tileLayer(`${ESRI}World_Street_Map/MapServer/tile/{z}/{y}/{x}`, { maxZoom: 19, attribution: ESRI_ATTRIBUTION }),
      ]);
    }
  }

  /** Show `layers`; when the first of them fails before any tile loaded, switch to `fallback()`. */
  private setBaseLayers(layers: L.TileLayer[], fallback?: () => L.TileLayer[]): void {
    for (const layer of this.baseLayers) layer.remove();
    this.baseLayers = layers;
    layers.forEach((layer) => layer.addTo(this.map));
    if (!fallback) return;

    let loaded = false;
    let errors = 0;
    layers[0].on('tileload', () => (loaded = true));
    layers[0].on('tileerror', () => {
      if (!loaded && ++errors === 4 && this.baseLayers === layers) this.setBaseLayers(fallback());
    });
  }

  /** Re-render the map layers whenever the signals they depend on change. */
  private bindState(): void {
    const injector = this.injector;
    effect(() => this.applyTheme(this.store.mapTheme()), { injector });
    effect(() => this.renderHeat(this.store.hotspots(), this.store.layers().heat), { injector });
    effect(() => this.renderAi(this.store.aiHotspots(), this.store.layers().ai), { injector });
    // Tell the driver when data is missing, instead of showing a map that just looks quiet.
    // (untracked: the toast writes its own signals and must not make these effects re-run.)
    effect(() => {
      if (this.store.aiUnavailable() && this.store.layers().ai) untracked(() => this.toast.show(this.i18n.t('data.aiUnavailable'), 5000));
    }, { injector });
    effect(() => {
      if (this.store.busyAreasError()) untracked(() => this.toast.show(this.i18n.t('data.stationsUnavailable'), 5000));
    }, { injector });
    effect(() => {
      if (this.store.eventsAreDemo()) untracked(() => this.toast.show(this.i18n.t('data.demoEvents'), 5000));
    }, { injector });
    effect(() => this.renderEvents(this.store.dayEvents(), this.store.layers().events), { injector });
    effect(() => {
      this.store.dayEvents(); // also redraw the stops when the event pins change (stop badges sit on them)
      this.store.layers().events;
      this.renderRoute(this.trip.route(), this.store.layers().route);
    }, { injector });
    effect(() => this.renderDriver(this.trip.driverPosition()), { injector });
    effect(() => {
      if (this.toolbar().filterOpen()) setTimeout(() => this.keepDriverVisible()); // after the menu is drawn
    }, { injector });

    this.trip.frames$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((frame) => this.onFrame(frame));
    this.store.focus$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((focus) => this.focus(focus));
  }

  // ---------- Rendering ----------
  /** Zoomed in, the scattered points overlap less: lower the ceiling so hotspots keep their colour. */
  private scaleHeat(): void {
    const z = this.map.getZoom();
    this.heat.setOptions({ max: Math.min(1.6, Math.max(0.2, 0.6 ** (z - 13))), radius: z >= 15 ? 46 : 36, blur: z >= 15 ? 34 : 28 });
  }

  private renderHeat(hotspots: Hotspot[], visible: boolean): void {
    this.heat.setLatLngs(visible ? toHeatPoints(hotspots) : []);

    this.areaLabels.clearLayers();
    if (visible) {
      for (const area of this.store.busyAreas()) {
        L.marker([area.lat, area.lng], {
          pane: 'labelPane',
          interactive: false,
          icon: L.divIcon({ className: '', html: `<span class="tx-area-label">${escapeHtml(area.name.toUpperCase())}</span>`, iconSize: [0, 0] }),
        }).addTo(this.areaLabels);
      }
    }

    // Surge badge on the busiest place
    const top = clusterHotspots(hotspots)[0];
    if (visible && top && top.intensity >= 0.75) {
      const multiplier = (1 + Math.min(top.intensity, 1.6) * 0.9).toFixed(1);
      this.surge
        .setLatLng([top.lat, top.lng])
        .setIcon(L.divIcon({ className: '', html: `<span class="tx-surge">${escapeHtml(this.i18n.t('map.surge', { x: this.i18n.number(Number(multiplier), 1) }))}</span>`, iconSize: [0, 0], iconAnchor: [0, 26] }))
        .addTo(this.map);
    } else {
      this.surge.remove();
    }
  }

  /** Backend AI model as a smooth heatmap (red = centre of a hotspot). Ranking/scores stay in the API for routing. */
  private renderAi(result: AiHotspotResult | null, visible: boolean): void {
    if (!visible || !result) {
      this.aiHeat.remove();
      return;
    }
    const top = Math.max(...result.heatmap.map((c) => c.demand), 1);
    this.aiHeat.setPoints(result.heatmap.map((c) => [c.lat, c.lng, c.demand / top]));
    this.aiHeat.addTo(this.map);
  }

  private renderEvents(events: CityEvent[], visible: boolean): void {
    this.eventLayer.clearLayers();
    this.eventMarkers.clear();
    if (visible) this.eventLayer.addTo(this.map);
    else this.eventLayer.remove();

    // One pin per venue: the biggest event of the day
    const byVenue = new Map<string, CityEvent[]>();
    for (const ev of events) byVenue.set(ev.venue.id, [...(byVenue.get(ev.venue.id) ?? []), ev]);

    for (const venueEvents of byVenue.values()) {
      const main = [...venueEvents].sort((a, b) => b.attendance - a.attendance)[0];
      const hot = demandLevel(eventSize(main)) === 'high';
      const marker = L.marker([main.venue.lat, main.venue.lng], {
        title: main.name,
        icon: L.divIcon({
          className: '',
          html: `<div class="tx-event-pin${hot ? ' hot' : ''}">${categoryIcon(main.category)}</div>`,
          iconSize: [34, 34],
          iconAnchor: [17, 17],
          popupAnchor: [0, -16],
        }),
      })
        .bindPopup(() => this.eventPopup(main), { autoPanPaddingTopLeft: [20, 70], autoPanPaddingBottomRight: [20, 20] })
        .addTo(this.eventLayer);
      for (const ev of venueEvents) this.eventMarkers.set(ev.id, marker);
    }
  }

  private renderRoute(route: PlannedRoute | null, visible: boolean): void {
    if (visible) this.routeLayer.addTo(this.map);
    else this.routeLayer.remove();

    this.drawPath(untracked(() => this.trip.remainingPath()), route);

    this.stopLayer.clearLayers();
    route?.stops.forEach((stop, i) => {
      // A stop at an event venue: the number becomes a small badge on the corner of the event pin,
      // so the pin itself stays visible and clickable (clicking the badge opens the event too).
      const eventMarker = this.eventMarkerAt(stop);
      const marker = L.marker([stop.lat, stop.lng], {
        pane: 'stopPane',
        title: stop.name,
        icon: eventMarker
          ? L.divIcon({ className: '', html: `<div class="tx-stop-pin badge${stop.done ? ' done' : ''}">${i + 1}</div>`, iconSize: [22, 22], iconAnchor: [-5, 27] })
          : L.divIcon({ className: '', html: `<div class="tx-stop-pin${stop.done ? ' done' : ''}">${i + 1}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] }),
      })
        .bindTooltip(`${escapeHtml(stop.name)} — ${escapeHtml(this.i18n.msg(stop.reason))}`, { direction: 'top', offset: eventMarker ? [16, -28] : [0, -12] })
        .addTo(this.stopLayer);
      if (eventMarker) marker.on('click', () => eventMarker.openPopup());
    });

    // Show the whole recommendation once, together with the other busy places
    if (route && route.path.length > 1 && visible && !this.hasFitted && !untracked(this.trip.active)) {
      this.hasFitted = true;
      const busy = clusterHotspots(untracked(this.store.hotspots))
        .filter((c) => c.intensity >= 0.3)
        .map((c) => L.latLng(c.lat, c.lng));
      this.map.fitBounds(L.latLngBounds([...route.path, ...busy]), {
        paddingTopLeft: [40, 140],
        paddingBottomRight: [40, 90],
        maxZoom: 15,
      });
    }
  }

  /**
   * The route still to drive: solid up to the next stop, dashed after it, with arrows that
   * show the direction (where the route comes back along the same street, the order stays clear).
   */
  private drawPath(remaining: L.LatLng[], route: PlannedRoute | null): void {
    const next = route?.stops.find((s) => !s.done);
    const split = next && remaining.length > 1 ? nearestIndex(remaining, L.latLng(next.lat, next.lng)) : remaining.length - 1;
    const now = remaining.slice(0, Math.max(split, 0) + 1);
    const later = split < remaining.length - 1 ? remaining.slice(split) : [];
    this.routeGlow.setLatLngs(now);
    this.routeLine.setLatLngs(now);
    this.routeLater.setLatLngs(later);

    this.arrowLayer.clearLayers();
    // About one arrow per 90 px on screen (and never closer than 300 m)
    const metresPerPixel = (40_075_016 * Math.cos((this.map.getCenter().lat * Math.PI) / 180)) / 2 ** (this.map.getZoom() + 8);
    const spacing = Math.max(300, 90 * metresPerPixel);
    const addArrows = (path: L.LatLng[], cls: string) => {
      let sinceLast = spacing * 0.6; // first arrow shortly after the start
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1];
        const b = path[i];
        const d = a.distanceTo(b);
        sinceLast += d;
        if (sinceLast < spacing || d < 1) continue;
        sinceLast = 0;
        const mid = L.latLng((a.lat + b.lat) / 2, (a.lng + b.lng) / 2);
        L.marker(mid, {
          pane: 'routePane',
          interactive: false,
          keyboard: false,
          icon: L.divIcon({
            className: '',
            html: `<div class="tx-route-arrow ${cls}" style="transform: rotate(${bearing(a, b).toFixed(0)}deg)"></div>`,
            iconSize: [14, 14],
            iconAnchor: [7, 7],
          }),
        }).addTo(this.arrowLayer);
      }
    };
    addArrows(now, 'now');
    addArrows(later, 'later');
  }

  /** The event pin (if any) at the place of a route stop. */
  private eventMarkerAt(point: { lat: number; lng: number }): L.Marker | undefined {
    if (!this.store.layers().events) return undefined;
    for (const marker of this.eventMarkers.values()) {
      if (marker.getLatLng().distanceTo([point.lat, point.lng]) < 60) return marker;
    }
    return undefined;
  }

  private renderDriver(position: L.LatLng): void {
    this.car.setLatLng(position);
    if (!untracked(this.trip.active)) this.setHeading(0);
  }

  /** Called on every animation frame while driving (outside the Angular zone). */
  private onFrame(frame: TripFrame): void {
    this.car.setLatLng(frame.position);
    this.setHeading(frame.heading);
    if (this.trip.follow()) this.map.panTo(frame.position, { animate: false });
    if (frame.remaining) this.drawPath(frame.remaining, this.trip.route());
  }

  private setHeading(degrees: number): void {
    const dot = this.car.getElement()?.querySelector<HTMLElement>('.tx-driver-dot');
    if (dot) dot.style.transform = `rotate(${degrees}deg)`;
  }

  private focus(focus: MapFocus): void {
    if (!(this.trip.active() && this.trip.follow())) this.map.flyTo([focus.lat, focus.lng], 15, { duration: 0.8 });
    if (focus.openPopup && focus.eventId != null && this.store.layers().events) {
      const id = focus.eventId;
      setTimeout(() => this.eventMarkers.get(id)?.openPopup(), 850); // after the fly animation and the re-render
    }
  }

  /** Popup content, built with DOM APIs (no HTML strings with event data). */
  private eventPopup(ev: CityEvent): HTMLElement {
    const level = demandLevel(eventSize(ev)); // at the peak (same as the pin and the calendar)
    const peak = peakPickupTime(ev);
    const forecast = this.store.forecastTime();
    const levelNow = demandLevel(eventIntensity(ev, forecast)); // at the forecast time (same moment as the route)
    const el = (tag: string, className: string, text = ''): HTMLElement => {
      const node = this.document.createElement(tag);
      node.className = className;
      node.textContent = text;
      return node;
    };
    const row = (label: string, value: HTMLElement): HTMLElement => {
      const r = el('div', 'tx-popup-row');
      r.append(el('span', 'tx-popup-sub', label), value);
      return r;
    };

    const root = el('div', 'tx-popup');
    const t = this.i18n.t;
    const button = el('button', 'tx-popup-btn', t('popup.showForecast', { time: formatTime(peak) })) as HTMLButtonElement;
    button.type = 'button';
    button.addEventListener('click', () => {
      this.zone.run(() => this.store.focusEvent(ev, false));
      this.map.closePopup();
    });
    root.append(
      el('div', 'tx-popup-title', ev.name),
      el('div', 'tx-popup-sub', `${ev.venue.name} · ${this.i18n.relativeDay(ev.start)} ${formatTime(ev.start)}–${formatTime(ev.end)}`),
      row(t('popup.visitors'), el('b', '', `~${ev.attendance.toLocaleString(this.i18n.locale(), { notation: 'compact', maximumFractionDigits: 1 })}`)),
      row(t('popup.peak'), el('b', '', formatTime(peak))),
      row(t('popup.peakDemand'), el('span', `badge ${level}`, t(`demand.${level}`))),
      row(t('popup.demandAt', { time: formatTime(forecast) }), el('span', `badge ${levelNow}`, t(`demand.${levelNow}`))),
      button,
    );
    return root;
  }
}

function categoryIcon(category: EventCategory): string {
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${CATEGORY_ICON[category]}</svg>`;
}

/** Index of the point of `path` closest to `point`. */
function nearestIndex(path: L.LatLng[], point: L.LatLng): number {
  let best = 0;
  let bestDistance = Infinity;
  path.forEach((p, i) => {
    const d = p.distanceTo(point);
    if (d < bestDistance) {
      bestDistance = d;
      best = i;
    }
  });
  return best;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}
