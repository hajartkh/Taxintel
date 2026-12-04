import { HttpErrorResponse } from '@angular/common/http';
import { TranslationKey } from '../core/i18n/i18n.service';

const MESSAGES: Record<string, TranslationKey> = {
  invalid_credentials: 'auth.error.credentials',
  email_taken: 'auth.error.taken',
  invalid_name: 'auth.error.name',
  invalid_email: 'auth.error.email',
  too_many_attempts: 'auth.error.tooMany',
  weak_password: 'auth.error.weak',
  invalid_token: 'auth.error.link',
};

/** Translation key for an error of /api/auth. */
export const authError = (error: HttpErrorResponse): TranslationKey => MESSAGES[error.error?.error] ?? 'auth.error.other';
