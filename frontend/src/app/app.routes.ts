import { inject } from '@angular/core';
import { CanActivateFn, Router, Routes } from '@angular/router';
import { DriverService } from './core/driver.service';

/**
 * Pages of the app are only open while the driver is signed in.
 * This only decides what to show: the data itself is protected by the backend.
 */
const signedIn: CanActivateFn = () => inject(DriverService).signedIn() || inject(Router).createUrlTree(['/login']);
const signedOut: CanActivateFn = () => !inject(DriverService).signedIn() || inject(Router).createUrlTree(['/']);

// `title` is a translation key (see core/i18n/title.strategy.ts).
// Pages are lazy loaded: each one (and Leaflet) only downloads when it is opened.
export const routes: Routes = [
  {
    path: '',
    title: 'page.home',
    canActivate: [signedIn],
    loadComponent: () => import('./home/home.component').then((m) => m.HomeComponent),
  },
  {
    path: 'calendar',
    title: 'calPage.title',
    canActivate: [signedIn],
    loadComponent: () => import('./calendar/calendar-page.component').then((m) => m.CalendarPageComponent),
  },
  {
    path: 'account',
    title: 'account.title',
    canActivate: [signedIn],
    loadComponent: () => import('./account/account.component').then((m) => m.AccountComponent),
  },
  {
    path: 'settings',
    title: 'settings.title',
    canActivate: [signedIn],
    loadComponent: () => import('./settings/settings.component').then((m) => m.SettingsComponent),
  },
  {
    path: 'login',
    title: 'auth.login.title',
    canActivate: [signedOut],
    loadComponent: () => import('./auth/login.component').then((m) => m.LoginComponent),
  },
  {
    path: 'register',
    title: 'auth.register.title',
    canActivate: [signedOut],
    loadComponent: () => import('./auth/register.component').then((m) => m.RegisterComponent),
  },
  {
    path: 'forgot-password',
    title: 'auth.forgot.title',
    loadComponent: () => import('./auth/forgot-password.component').then((m) => m.ForgotPasswordComponent),
  },
  {
    path: 'reset-password',
    title: 'auth.reset.title',
    loadComponent: () => import('./auth/reset-password.component').then((m) => m.ResetPasswordComponent),
  },
  {
    path: 'route-finder',
    title: 'page.routeFinder',
    canActivate: [signedIn],
    loadComponent: () => import('./route-finder/route-finder.component').then((m) => m.RouteFinderComponent),
  },
  {
    // Unknown address: say so (with a way back) instead of silently opening the home page.
    path: '**',
    title: 'notFound.title',
    loadComponent: () => import('./not-found/not-found.component').then((m) => m.NotFoundComponent),
  },
];
