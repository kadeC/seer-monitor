import { isTauriRuntime } from './telemetryBridge';

export interface UpdateCheckResult {
  status: 'up_to_date' | 'available' | 'error' | 'preview';
  version?: string;
  notes?: string;
  message: string;
}

export async function getAutostartEnabled(): Promise<boolean> {
  if (!isTauriRuntime()) {
    return localStorage.getItem('seer_preview_autostart') === 'true';
  }
  try {
    const { isEnabled } = await import('@tauri-apps/plugin-autostart');
    return await isEnabled();
  } catch {
    return false;
  }
}

export async function setAutostartEnabled(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) {
    localStorage.setItem('seer_preview_autostart', String(enabled));
    return enabled;
  }
  try {
    const { enable, disable, isEnabled } = await import('@tauri-apps/plugin-autostart');
    if (enabled) {
      await enable();
    } else {
      await disable();
    }
    return await isEnabled();
  } catch (err) {
    console.warn('Autostart toggle failed:', err);
    return false;
  }
}

export async function getMinimizeToTray(): Promise<boolean> {
  if (!isTauriRuntime()) {
    const stored = localStorage.getItem('seer_preview_tray');
    return stored === null ? true : stored === 'true';
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('get_minimize_to_tray');
  } catch {
    return true;
  }
}

export async function setMinimizeToTray(enabled: boolean): Promise<boolean> {
  if (!isTauriRuntime()) {
    localStorage.setItem('seer_preview_tray', String(enabled));
    return enabled;
  }
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('set_minimize_to_tray', { enabled });
  } catch {
    return enabled;
  }
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  if (!isTauriRuntime()) {
    return {
      status: 'preview',
      message: 'Seer Monitor v0.2.0 — Auto-updater active in native desktop builds',
    };
  }
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) {
      return {
        status: 'up_to_date',
        message: 'You are on the latest version (v0.2.0).',
      };
    }
    return {
      status: 'available',
      version: update.version,
      notes: update.body ?? undefined,
      message: `Seer Monitor v${update.version} is ready to install.`,
    };
  } catch (err) {
    return {
      status: 'error',
      message: `Update check unavailable: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function downloadAndInstallUpdate(
  onProgress?: (pct: number) => void
): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const { relaunch } = await import('@tauri-apps/plugin-process');
    const update = await check();
    if (!update) return false;

    let downloaded = 0;
    let total = 0;
    await update.downloadAndInstall((event) => {
      if (event.event === 'Started') {
        total = event.data.contentLength ?? 0;
      } else if (event.event === 'Progress') {
        downloaded += event.data.chunkLength;
        if (total > 0 && onProgress) {
          onProgress(Math.min(100, Math.round((downloaded / total) * 100)));
        }
      } else if (event.event === 'Finished' && onProgress) {
        onProgress(100);
      }
    });
    await relaunch();
    return true;
  } catch (err) {
    console.warn('Update installation failed:', err);
    return false;
  }
}
