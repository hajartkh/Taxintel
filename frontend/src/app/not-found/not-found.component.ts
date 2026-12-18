import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { I18nService } from '../core/i18n/i18n.service';

/** Shown for an address that does not exist, instead of silently jumping to the home page. */
@Component({
  selector: 'app-not-found',
  standalone: true,
  imports: [RouterLink],
  template: `
    <div class="wrap">
      <div class="code" aria-hidden="true">404</div>
      <h1>{{ t('notFound.title') }}</h1>
      <p>{{ t('notFound.body', { path: path }) }}</p>
      <a class="cta" routerLink="/">{{ t('common.backToMap') }}</a>
    </div>
  `,
  styles: `
    :host { flex: 1; display: grid; place-items: center; padding: 40px 20px; }
    .wrap { max-width: 420px; text-align: center; }
    .code { color: var(--tx-yellow); font-size: 56px; font-weight: 800; line-height: 1; }
    h1 { margin: 12px 0 8px; font-size: 24px; font-weight: 800; }
    p { margin: 0 0 22px; color: var(--tx-muted); overflow-wrap: anywhere; }
    .cta {
      display: inline-flex; align-items: center; min-height: 48px; padding: 0 22px;
      border-radius: var(--tx-radius); background: var(--tx-yellow); color: #000;
      font-weight: 800; text-decoration: none;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFoundComponent {
  readonly t = inject(I18nService).t;
  /** The address that was asked for (the segments the wildcard route matched). */
  readonly path = '/' + inject(ActivatedRoute).snapshot.url.map((s) => s.path).join('/');
}
