import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { I18nService } from '../../../core/i18n/i18n.service';
import { FavoritesService } from '../../../favorites/favorites.service';
import { StarButtonComponent } from '../../../favorites/star-button.component';
import { formatTime } from '../../../shared/utils/time';
import { HOME_CONFIG } from '../../home.config';
import { demandLevel } from '../../logic/demand-model';
import { TripService } from '../../services/trip.service';
import { HomeStore } from '../../state/home.store';
import { DemandBadgeComponent } from '../demand-badge/demand-badge.component';

/** Summary and stops of the recommended route. */
@Component({
  selector: 'app-smart-route',
  standalone: true,
  imports: [DemandBadgeComponent, StarButtonComponent],
  templateUrl: './smart-route.component.html',
  styleUrl: './smart-route.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SmartRouteComponent {
  readonly trip = inject(TripService);
  readonly favorites = inject(FavoritesService);
  private readonly store = inject(HomeStore);
  readonly i18n = inject(I18nService);
  readonly t = this.i18n.t;

  readonly basis = computed(() => {
    const t = this.store.forecastTime();
    return this.t('route.basis', { day: this.i18n.relativeDay(t, new Date(), false), time: formatTime(t) });
  });

  readonly summary = computed(() => {
    const route = this.trip.route();
    if (!route) return null;
    const km = route.length / 1000;
    return {
      distance: `${this.i18n.number(km, 1)} km`,
      time: `${Math.max(1, Math.round((km / HOME_CONFIG.avgCitySpeedKmh) * 60))} min`,
      stops: route.stops.length,
    };
  });

  /** Status line under the route (translated, so it follows a language change). */
  readonly info = computed(() => {
    const info = this.trip.info();
    return info ? this.i18n.msg(info) : '';
  });

  /** Stops with their demand level and expected arrival (the level is for that moment). */
  readonly stops = computed(() =>
    (this.trip.route()?.stops ?? []).map((stop) => ({
      stop,
      level: demandLevel(stop.intensity),
      eta: stop.eta && !stop.done ? formatTime(stop.eta) : null,
    })),
  );

  /** The route on screen when it is one of the favourites. */
  readonly saved = computed(() => this.favorites.findRoute(this.trip.route()?.stops ?? []));

  /** Star: save the stops of this route, or remove them from the favourites. */
  toggleStar(): void {
    const saved = this.saved();
    if (saved) {
      this.favorites.removeRoute(saved._id);
      return;
    }
    const stops = (this.trip.route()?.stops ?? []).map(({ name, lat, lng }) => ({ name, lat, lng }));
    const name = [...new Set([stops[0].name, stops[stops.length - 1].name])].join(' → ');
    this.favorites.saveRoute(name.slice(0, 100), stops);
  }

  /** The time of the route is the time on the forecast slider: open it, so the driver can pick another time. */
  pickTime(): void {
    this.store.forecastOpen.set(true);
    setTimeout(() => {
      const slider = document.querySelector<HTMLInputElement>('app-forecast-card input[type="range"]');
      slider?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      slider?.focus({ preventScroll: true });
    }, 350); // after the card has slid open
  }

  setFollow(event: Event): void {
    this.trip.follow.set((event.target as HTMLInputElement).checked);
  }
}
