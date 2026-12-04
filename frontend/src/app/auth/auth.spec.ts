import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../app.routes';
import { DriverService } from '../core/driver.service';
import { I18nService } from '../core/i18n/i18n.service';
import { sessionInterceptor } from '../core/session.interceptor';
import { EventsService } from '../events/events.service';
import { ForgotPasswordComponent } from './forgot-password.component';
import { LoginComponent } from './login.component';
import { RegisterComponent } from './register.component';
import { ResetPasswordComponent } from './reset-password.component';

const ACCOUNT = { email: 'sam@example.com', displayName: 'Sam van den Berg' };

describe('Login and password reset', () => {
  let http: HttpTestingController;
  let driver: DriverService;
  let harness: RouterTestingHarness;

  /** Checks where the app wants to go, without opening that page. */
  const catchNavigation = () => spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
  const page = () => harness.routeNativeElement as HTMLElement;

  function fill(id: string, value: string): void {
    const input = page().querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }
  function submit(): void {
    page().querySelector('form')!.dispatchEvent(new Event('submit'));
    harness.detectChanges();
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    TestBed.inject(I18nService).lang.set('en');
    http = TestBed.inject(HttpTestingController);
    driver = TestBed.inject(DriverService);
    harness = await RouterTestingHarness.create();
  });
  afterEach(() => http.verify());

  it('shows the login page instead of a protected page', async () => {
    await harness.navigateByUrl('/settings');
    expect(TestBed.inject(Router).url).toBe('/login');
  });

  it('signs in and uses the name of the driver', async () => {
    const login = await harness.navigateByUrl('/login', LoginComponent);
    const navigate = catchNavigation();
    fill('email', ACCOUNT.email);
    fill('password', 'correct horse battery');
    submit();
    const request = http.expectOne('/api/auth/login');
    expect(request.request.body).toEqual({ email: ACCOUNT.email, password: 'correct horse battery' });
    expect(login.busy()).toBeTrue();
    request.flush({ driver: ACCOUNT });
    expect(driver.signedIn()).toBeTrue();
    expect(driver.profile().firstName).toBe('Sam');
    expect(driver.profile().initials).toBe('SB');
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('shows an error and clears the password when signing in fails', async () => {
    const login = await harness.navigateByUrl('/login', LoginComponent);
    fill('email', ACCOUNT.email);
    fill('password', 'wrong');
    submit();
    http.expectOne('/api/auth/login').flush({ error: 'invalid_credentials' }, { status: 401, statusText: 'Unauthorized' });
    harness.detectChanges();
    expect(page().querySelector('[role=alert]')?.textContent).toContain('Wrong email or password');
    expect(login.password).toBe('');
    expect(driver.signedIn()).toBeFalse();
  });

  it('registers an account and signs in', async () => {
    await harness.navigateByUrl('/register', RegisterComponent);
    const navigate = catchNavigation();
    fill('name', ACCOUNT.displayName);
    fill('email', ACCOUNT.email);
    fill('password', 'correct horse battery');
    fill('repeat', 'something different');
    submit();
    expect(page().querySelector('[role=alert]')?.textContent).toContain('not the same');

    fill('repeat', 'correct horse battery');
    submit();
    http.expectOne('/api/auth/register').flush({ error: 'email_taken' }, { status: 409, statusText: 'Conflict' });
    harness.detectChanges();
    expect(page().querySelector('[role=alert]')?.textContent).toContain('already has an account');

    submit();
    const request = http.expectOne('/api/auth/register');
    expect(request.request.body).toEqual({
      name: ACCOUNT.displayName,
      email: ACCOUNT.email,
      password: 'correct horse battery',
    });
    request.flush({ driver: ACCOUNT });
    expect(driver.signedIn()).toBeTrue();
    expect(navigate).toHaveBeenCalledWith('/');
  });

  it('ends the session when the backend answers 401', () => {
    const navigate = catchNavigation();
    driver.load().subscribe();
    http.expectOne('/api/auth/me').flush({ driver: ACCOUNT });
    expect(driver.signedIn()).toBeTrue();
    TestBed.inject(EventsService).getEvents().subscribe({ error: () => undefined });
    http.expectOne('/api/events').flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(driver.signedIn()).toBeFalse();
    expect(navigate).toHaveBeenCalledWith('/login');
  });

  it('is signed out when the backend cannot be reached', () => {
    driver.load().subscribe();
    http.expectOne('/api/auth/me').error(new ProgressEvent('error'));
    expect(driver.signedIn()).toBeFalse();
  });

  it('asks for a reset link without saying whether the account exists', async () => {
    await harness.navigateByUrl('/forgot-password', ForgotPasswordComponent);
    fill('email', 'nobody@example.com');
    submit();
    http.expectOne('/api/auth/forgot-password').flush(null, { status: 202, statusText: 'Accepted' });
    harness.detectChanges();
    expect(page().textContent).toContain('If nobody@example.com has an account');
  });

  it('sends the token from the link with the new password', async () => {
    await harness.navigateByUrl('/reset-password#token=abc_-123', ResetPasswordComponent);
    fill('password', 'a brand new password');
    fill('repeat', 'something different');
    submit();
    expect(page().querySelector('[role=alert]')?.textContent).toContain('not the same');

    fill('repeat', 'a brand new password');
    submit();
    const request = http.expectOne('/api/auth/reset-password');
    expect(request.request.body).toEqual({ token: 'abc_-123', password: 'a brand new password', lang: 'en' });
    request.flush(null, { status: 204, statusText: 'No Content' });
    harness.detectChanges();
    expect(page().textContent).toContain('Your password was changed');
  });
});
