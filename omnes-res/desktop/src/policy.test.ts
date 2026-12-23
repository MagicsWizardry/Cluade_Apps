import { describe, it, expect } from 'vitest';
import { Reconnect, UpdateFlow } from './policy';

describe('quiet reconnect', () => {
  it('retries quietly and only reports offline after two minutes of failures', () => {
    const r = new Reconnect();
    let t = 0;
    const steps: [number, boolean][] = [];
    for (let i = 0; i < 6; i++) {
      const d = r.failed(t);
      steps.push([d.retryIn, d.showOffline]);
      t += d.retryIn;
    }
    expect(steps).toEqual([
      [5_000, false],
      [15_000, false],
      [30_000, false],
      [60_000, false],
      [60_000, false],
      [60_000, true],
    ]);
    expect(r.reconnecting).toBe(true);
  });
  it('starts over after a good sync, so a brief drop never shows offline', () => {
    const r = new Reconnect();
    r.failed(0);
    r.failed(5_000);
    r.succeeded();
    expect(r.reconnecting).toBe(false);
    expect(r.failed(300_000).showOffline).toBe(false);
    expect(r.failed(500_000).showOffline).toBe(false);
  });
});

describe('updates', () => {
  it('asks once per version and never closes the app by itself', () => {
    const u = new UpdateFlow();
    expect(u.onClose()).toBe('none');
    expect(u.downloaded('1.5.1')).toBe(true);
    expect(u.downloaded('1.5.1')).toBe(false);
    // no answer yet: closing the app installs it
    expect(u.onClose()).toBe('install');
    expect(u.choose('later')).toBe('wait');
    expect(u.onClose()).toBe('install');
    expect(u.downloaded('1.5.2')).toBe(true);
  });
  it('restart now installs at once, not again on close', () => {
    const u = new UpdateFlow();
    u.downloaded('1.5.1');
    expect(u.choose('now')).toBe('restart');
    expect(u.onClose()).toBe('none');
  });
});
