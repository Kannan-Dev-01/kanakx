/**
 * Saving a generated file, and reading one back.
 *
 * Android has no "downloads folder" a WebView can write to directly, so a
 * file is written to app cache and handed to the system share sheet — the
 * user picks Drive, Files, WhatsApp or whatever they want. In a browser it
 * is an ordinary download.
 */
import { Injectable } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export type SaveOutcome = 'shared' | 'downloaded' | 'cancelled' | 'failed';

@Injectable({ providedIn: 'root' })
export class FileService {
  readonly isNative = Capacitor.isNativePlatform();

  /** Text payloads (JSON, CSV). */
  async saveText(filename: string, text: string, mime: string, title: string): Promise<SaveOutcome> {
    if (!this.isNative) return this.browserDownload(filename, new Blob([text], { type: mime }));
    try {
      await Filesystem.writeFile({
        path: filename,
        data: text,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });
      return await this.shareFromCache(filename, title, mime);
    } catch {
      return 'failed';
    }
  }

  /** Binary payloads (XLSX, PDF, PNG). */
  async saveBinary(filename: string, data: Blob | ArrayBuffer, mime: string, title: string): Promise<SaveOutcome> {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    if (!this.isNative) return this.browserDownload(filename, blob);
    try {
      const base64 = await this.blobToBase64(blob);
      await Filesystem.writeFile({ path: filename, data: base64, directory: Directory.Cache });
      return await this.shareFromCache(filename, title, mime);
    } catch {
      return 'failed';
    }
  }

  private async shareFromCache(filename: string, title: string, mime: string): Promise<SaveOutcome> {
    const { uri } = await Filesystem.getUri({ path: filename, directory: Directory.Cache });
    try {
      await Share.share({ title, text: title, files: [uri], dialogTitle: 'Save or send ' + filename });
      return 'shared';
    } catch (e) {
      // The share sheet throws when the user dismisses it — not a failure.
      const msg = String((e as Error)?.message ?? '').toLowerCase();
      return msg.includes('cancel') || msg.includes('abort') ? 'cancelled' : 'failed';
    }
  }

  private browserDownload(filename: string, blob: Blob): SaveOutcome {
    try {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return 'downloaded';
    } catch {
      return 'failed';
    }
  }

  private blobToBase64(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => {
        const result = String(reader.result ?? '');
        resolve(result.slice(result.indexOf(',') + 1));
      };
      reader.readAsDataURL(blob);
    });
  }

  /** Opens the platform file picker and returns the chosen file's text. */
  pickTextFile(accept = '.json,.csv,application/json,text/csv'): Promise<{ name: string; text: string } | null> {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.style.position = 'fixed';
      input.style.left = '-9999px';
      document.body.appendChild(input);

      let settled = false;
      const finish = (v: { name: string; text: string } | null): void => {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(v);
      };

      input.onchange = async () => {
        const file = input.files?.[0];
        if (!file) return finish(null);
        if (file.size > 25 * 1024 * 1024) return finish({ name: file.name, text: '' });
        try {
          finish({ name: file.name, text: await file.text() });
        } catch {
          finish({ name: file.name, text: '' });
        }
      };
      // If the picker is dismissed, nothing fires — clean up on the next focus.
      window.addEventListener('focus', () => setTimeout(() => finish(null), 1500), { once: true });
      input.click();
    });
  }
}
