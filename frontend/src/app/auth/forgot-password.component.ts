import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { I18nService, TranslationKey } from '../core/i18n/i18n.service';
import { authError } from './auth-error';

/** Asks for a mail with a reset link. Never shows whether the account exists. */
@Component({
  selector: 'app-forgot-password',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './forgot-password.component.html',
  styleUrl: './auth.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ForgotPasswordComponent {
  private readonly http = inject(HttpClient);
  private readonly i18n = inject(I18nService);
  readonly t = this.i18n.t;

  email = '';
  readonly busy = signal(false);
  readonly sent = signal(false);
  readonly error = signal<TranslationKey | null>(null);

  submit(): void {
    if (this.busy() || !this.email) return;
    this.busy.set(true);
    this.error.set(null);
    this.http.post('/api/auth/forgot-password', { email: this.email, lang: this.i18n.lang() }).subscribe({
      next: () => this.sent.set(true),
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(authError(error));
      },
    });
  }
}
