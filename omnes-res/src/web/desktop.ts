// The Windows app exposes `window.omnesDesktop` (see desktop/preload.cjs). In a browser it is absent.

export type SyncState = 'off' | 'synced' | 'syncing' | 'offline' | 'signin' | 'error';

export interface DesktopStatus {
  state: SyncState;
  /** the server this PC syncs with */
  server?: string;
  device?: string;
  lastSync?: number;
  message?: string;
  /** languages that the last sync changed here, so an open one can reload */
  changed?: string[];
  /** a notice: a language was edited here and on the server, and merged */
  merged?: string;
  version: string;
}

export interface DesktopBridge {
  status(): Promise<DesktopStatus>;
  connect(server: string, password: string, device: string): Promise<{ ok: boolean; error?: string }>;
  disconnect(): Promise<void>;
  syncNow(): Promise<void>;
  onStatus(cb: (s: DesktopStatus) => void): () => void;
}

declare global {
  interface Window {
    omnesDesktop?: DesktopBridge;
  }
}

export const desktop = (): DesktopBridge | undefined => window.omnesDesktop;

export const SYNC_LABEL: Record<SyncState, string> = {
  off: 'Not syncing',
  synced: 'Synced',
  syncing: 'Syncing…',
  offline: 'Offline',
  signin: 'Needs sign-in',
  error: 'Sync problem',
};

export const WINDOWS_APP_URL = 'https://github.com/magicswizardry/cluade_apps/releases/download/omnes-res-desktop/OmnesRes-Setup.exe';
