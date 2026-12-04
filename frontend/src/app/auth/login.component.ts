import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { DriverService } from '../core/driver.service';
import { I18nService, TranslationKey } from '../core/i18n/i18n.service';
import { authError } from './auth-error';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './login.component.html',
  styleUrl: './auth.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LoginComponent {
  private readonly driver = inject(DriverService);
  private readonly router = inject(Router);
  readonly t = inject(I18nService).t;

  email = '';
  password = '';
  readonly busy = signal(false);
  readonly error = signal<TranslationKey | null>(null);

  submit(): void {
    if (this.busy() || !this.email || !this.password) return;
    this.busy.set(true);
    this.error.set(null);
    this.driver.signIn(this.email, this.password).subscribe({
      next: () => this.router.navigateByUrl('/'),
      error: (error: HttpErrorResponse) => {
        this.password = '';
        this.busy.set(false);
        this.error.set(authError(error));
      },
    });
  }
}
