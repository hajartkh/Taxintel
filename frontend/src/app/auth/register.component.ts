import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { DriverService } from '../core/driver.service';
import { I18nService, TranslationKey } from '../core/i18n/i18n.service';
import { authError } from './auth-error';

/** Creates an account; the driver is signed in right away. */
@Component({
  selector: 'app-register',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './register.component.html',
  styleUrl: './auth.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegisterComponent {
  private readonly driver = inject(DriverService);
  private readonly router = inject(Router);
  readonly t = inject(I18nService).t;

  name = '';
  email = '';
  password = '';
  repeat = '';
  readonly busy = signal(false);
  readonly error = signal<TranslationKey | null>(null);

  submit(): void {
    if (this.busy()) return;
    if (this.password !== this.repeat) return this.error.set('auth.error.mismatch');
    this.busy.set(true);
    this.error.set(null);
    this.driver.register(this.name, this.email, this.password).subscribe({
      next: () => this.router.navigateByUrl('/'),
      error: (error: HttpErrorResponse) => {
        this.busy.set(false);
        this.error.set(authError(error));
      },
    });
  }
}
