import { APP_INITIALIZER, ApplicationConfig, inject, provideZoneChangeDetection } from '@angular/core';
import { TitleStrategy, provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { DriverService } from './core/driver.service';
import { TranslatedTitleStrategy } from './core/i18n/title.strategy';
import { sessionInterceptor } from './core/session.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideHttpClient(withInterceptors([sessionInterceptor])),
    // Know who is signed in before the first page opens
    {
      provide: APP_INITIALIZER,
      multi: true,
      useFactory: () => {
        const driver = inject(DriverService);
        return () => driver.load();
      },
    },
    // Tab titles in the chosen language
    { provide: TitleStrategy, useExisting: TranslatedTitleStrategy },
  ],
};
