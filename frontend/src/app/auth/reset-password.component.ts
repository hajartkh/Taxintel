import { Location } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DriverService } from '../core/driver.service';
import { I18nService, TranslationKey } from '../core/i18n/i18n.service';
import { authError } from './auth-error';

/** Opened from the link in the mail: /reset-password#token=... */
@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './reset-password.component.html',
  styleUrl: './auth.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResetPasswordComponent {
  private readonly http = inject(HttpClient);
  private readonly driver = inject(DriverService);
  private readonly i18n = inject(I18nService);
  private readonly token = new URLSearchParams(inject(ActivatedRoute).snapshot.fragment ?? '').get('token');
  readonly t = this.i18n.t;

  password = '';
  repeat = '';
  readonly busy = signal(false);
  readonly done = signal(false);
  readonly error = signal<TranslationKey | null>(null);

  constructor() {
    inject(Location).replaceState('/reset-password'); // keep the token out of the browser history
  }

  submit(): void {
    if (this.busy()) return;
    if (this.password.length < 12) return this.error.set('auth.error.weak');
    if (this.password !== this.repeat) return this.error.set('auth.error.mismatch');
    this.busy.set(true);
    this.error.set(null);
    const body = { token: this.token, password: this.password, lang: this.i18n.lang() };
    this.http.post('/api/auth/reset-password', body).subscribe({
      next: () => {
        this.driver.sessionEnded(); // the backend signed this driver out everywhere
        this.done.set(true);
      },
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(authError(error));
      },
    });
  }
}
