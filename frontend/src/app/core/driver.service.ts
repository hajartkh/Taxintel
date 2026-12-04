import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, map, of, tap } from 'rxjs';

export interface DriverProfile {
  firstName: string;
  fullName: string;
  initials: string;
  online: boolean;
  earningsToday: number;
  tripsToday: number;
}

interface Account {
  email: string;
  displayName: string;
}

/**
 * The signed-in driver. The session itself is an HttpOnly cookie that scripts cannot read,
 * so the backend tells who is signed in. Earnings and trips are still dummy data.
 */
@Injectable({ providedIn: 'root' })
export class DriverService {
  private readonly http = inject(HttpClient);
  private readonly account = signal<Account | null>(null);

  readonly signedIn = computed(() => this.account() !== null);

  readonly profile = computed<DriverProfile>(() => {
    const fullName = this.account()?.displayName ?? '';
    const names = fullName.split(/\s+/).filter(Boolean);
    return {
      firstName: names[0] ?? '',
      fullName,
      initials: [names[0], names.length > 1 ? names[names.length - 1] : ''].map((n) => n?.charAt(0) ?? '').join('').toUpperCase(),
      online: true,
      earningsToday: 84,
      tripsToday: 12,
    };
  });

  /** Restores the session when the app starts (see app.config.ts). */
  load(): Observable<void> {
    return this.http.get<{ driver: Account | null }>('/api/auth/me').pipe(
      catchError(() => of({ driver: null })),
      map(({ driver }) => this.account.set(driver)),
    );
  }

  signIn(email: string, password: string): Observable<void> {
    return this.http
      .post<{ driver: Account }>('/api/auth/login', { email, password })
      .pipe(map(({ driver }) => this.account.set(driver)));
  }

  /** Creates an account and signs in. */
  register(name: string, email: string, password: string): Observable<void> {
    return this.http
      .post<{ driver: Account }>('/api/auth/register', { name, email, password })
      .pipe(map(({ driver }) => this.account.set(driver)));
  }

  signOut(): Observable<unknown> {
    return this.http.post('/api/auth/logout', {}).pipe(tap(() => this.sessionEnded()));
  }

  /** The backend no longer accepts the session. */
  sessionEnded(): void {
    this.account.set(null);
  }
}
