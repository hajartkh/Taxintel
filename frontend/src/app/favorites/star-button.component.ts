import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { I18nService } from '../core/i18n/i18n.service';
import { FavoritesService } from './favorites.service';

/** Star to add something to the favourites or remove it. */
@Component({
  selector: 'app-star-button',
  standalone: true,
  templateUrl: './star-button.component.html',
  styleUrl: './star-button.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StarButtonComponent {
  readonly t = inject(I18nService).t;
  /** What the star belongs to (for screen readers). */
  readonly name = input.required<string>();
  readonly starred = input.required<boolean>();
  readonly toggled = output<void>();

  private readonly status = inject(FavoritesService).status;
  /** Loading or saving the favourites went wrong. */
  readonly failed = computed(() => this.status() === 'failed');
}
