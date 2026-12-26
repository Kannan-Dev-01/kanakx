/**
 * Native shell integration: system bars, splash screen and the
 * hardware back button. No-ops in the browser.
 */
import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';
import { App as CapApp } from '@capacitor/app';
import { Router } from '@angular/router';
import { SheetService } from '../../shared/sheet.service';

const NAVY = '#070b14';
const LIGHT = '#f4f6fb';

@Injectable({ providedIn: 'root' })
export class NativeService {
  private readonly router = inject(Router);
  private readonly sheet = inject(SheetService);
  readonly isNative = Capacitor.isNativePlatform();

  async init(isDark: () => boolean): Promise<void> {
    if (!this.isNative) return;
    await this.applyBars(isDark());
    await SplashScreen.hide();

    // Android back button: close a sheet first, then go up, then exit.
    await CapApp.addListener('backButton', ({ canGoBack }) => {
      if (this.sheet.confirmRequest()) { this.sheet.answerConfirm(false); return; }
      if (this.sheet.current()) { this.sheet.close(); return; }
      if (this.router.url !== '/dashboard') {
        if (canGoBack) window.history.back();
        else void this.router.navigate(['/dashboard']);
        return;
      }
      void CapApp.exitApp();
    });
  }

  /** Keep the system bars on the app's ground colour in both themes. */
  async applyBars(dark: boolean): Promise<void> {
    if (!this.isNative) return;
    try {
      // Android 15+ enforces edge-to-edge and ignores setBackgroundColor,
      // so the page draws behind the bars instead and paints them with its
      // own background; the layout keeps clear with env(safe-area-inset-*).
      // (overlay:false is deliberately NOT used — it collapses the WebView.)
      await StatusBar.setOverlaysWebView({ overlay: true });
      await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light });
    } catch {
      /* status bar is unavailable on some devices — not fatal */
    }
  }
}
