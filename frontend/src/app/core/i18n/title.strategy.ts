import { Injectable, effect, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';
import { I18nService, TranslationKey } from './i18n.service';

/**
 * Browser tab title in the chosen language. The `title` of a route in app.routes.ts is a
 * translation key; the tab shows "TaxIntel · <translated title>" and follows language changes.
 */
@Injectable({ providedIn: 'root' })
export class TranslatedTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly i18n = inject(I18nService);
  /** A signal, so the effect below also runs again when the page changes. */
  private readonly key = signal<TranslationKey | null>(null);

  constructor() {
    super();
    // Reads both the page key and (through t) the language: a language change updates the tab too.
    effect(() => {
      const key = this.key();
      this.title.setTitle(key ? `TaxIntel · ${this.i18n.t(key)}` : 'TaxIntel');
    });
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    const key = (this.buildTitle(snapshot) as TranslationKey | undefined) ?? null;
    this.key.set(key);
    this.title.setTitle(key ? `TaxIntel · ${this.i18n.t(key)}` : 'TaxIntel'); // right away, not after the next change detection
  }
}
