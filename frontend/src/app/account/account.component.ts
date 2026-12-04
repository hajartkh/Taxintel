import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ClockService } from '../core/clock.service';
import { DriverService } from '../core/driver.service';
import { I18nService } from '../core/i18n/i18n.service';
import { FavoritesService, SavedRoute } from '../favorites/favorites.service';
import { StarButtonComponent } from '../favorites/star-button.component';
import { formatLongDate, formatTime } from '../shared/utils/time';

/** Account of the driver: the starred events and routes. */
@Component({
  selector: 'app-account',
  standalone: true,
  imports: [RouterLink, StarButtonComponent],
  templateUrl: './account.component.html',
  styleUrl: './account.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountComponent {
  private readonly clock = inject(ClockService);
  private readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  readonly favorites = inject(FavoritesService);
  readonly driver = inject(DriverService).profile;
  readonly t = this.i18n.t;

  /** Upcoming events first (soonest on top), then the past ones (latest on top). */
  readonly events = computed(() => {
    const now = this.clock.now().getTime();
    const items = this.favorites.events().map((event) => {
      const start = new Date(event.startsAt);
      const past = new Date(event.endsAt ?? event.startsAt).getTime() < now;
      const when = `${formatLongDate(start, this.i18n.locale())}, ${formatTime(start)}`;
      return { event, when, past, order: past ? now - start.getTime() : start.getTime() - now };
    });
    return items.sort((a, b) => Number(a.past) - Number(b.past) || a.order - b.order);
  });

  readonly routes = computed(() =>
    this.favorites.routes().map((route) => ({ route, stops: route.stops.map((s) => s.name).join(' → ') })),
  );

  rename(route: SavedRoute, event: Event): void {
    const input = event.target as HTMLInputElement;
    const name = input.value.trim();
    if (name) this.favorites.renameRoute(route._id, name);
    else input.value = route.name;
  }

  showOnMap(route: SavedRoute): void {
    this.favorites.chosenRoute.set(route);
    this.router.navigateByUrl('/');
  }
}
