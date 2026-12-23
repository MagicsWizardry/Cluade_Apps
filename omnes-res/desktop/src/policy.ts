// Decisions the Windows app makes, kept apart from Electron so they can be tested.

/**
 * Reconnecting to the server: a failed sync is retried quietly (5 s, 15 s, 30 s, then every minute),
 * and "offline" is only shown once the server has failed for about two minutes in a row.
 */
export class Reconnect {
  static readonly DELAYS = [5_000, 15_000, 30_000, 60_000];
  static readonly OFFLINE_AFTER = 120_000;
  private firstFailure: number | null = null;
  private failures = 0;

  /** A sync failed: when to try again, and whether to tell the person yet. */
  failed(now: number): { retryIn: number; showOffline: boolean } {
    if (this.firstFailure === null) this.firstFailure = now;
    const retryIn = Reconnect.DELAYS[Math.min(this.failures, Reconnect.DELAYS.length - 1)];
    this.failures++;
    return { retryIn, showOffline: this.failures >= 3 && now - this.firstFailure >= Reconnect.OFFLINE_AFTER };
  }

  succeeded(): void {
    this.firstFailure = null;
    this.failures = 0;
  }

  get reconnecting(): boolean {
    return this.failures > 0;
  }
}

/**
 * An update that has downloaded: the person chooses "Restart now" or "Later". The app never closes
 * by itself; with "Later" (or no answer yet) it installs quietly when they next close it.
 */
export class UpdateFlow {
  version: string | null = null;
  private asked = new Set<string>();
  private answer: 'now' | 'later' | null = null;

  /** An update finished downloading: whether to show the pop-up (once per version). */
  downloaded(version: string): boolean {
    if (this.version !== version) this.answer = null;
    this.version = version;
    if (this.asked.has(version)) return false;
    this.asked.add(version);
    return true;
  }

  choose(answer: 'now' | 'later'): 'restart' | 'wait' {
    this.answer = answer;
    return answer === 'now' ? 'restart' : 'wait';
  }

  /** The app is closing: install now (quietly, without reopening) when an update is waiting. */
  onClose(): 'install' | 'none' {
    return this.version && this.answer !== 'now' ? 'install' : 'none';
  }
}
