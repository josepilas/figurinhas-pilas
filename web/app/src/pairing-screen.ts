// SPDX-License-Identifier: MPL-2.0
export type ScreenLock = {
  readonly released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', listener: () => void, options: { once: boolean }): void;
};
export type ScreenLockState = 'idle' | 'requesting' | 'held' | 'released' | 'unavailable';

/** Only keeps a visible pairing page's screen awake. Never keeps background JS alive. */
export class PairingScreenLock {
  private active = false;
  private generation = 0;
  private sentinel?: ScreenLock;

  constructor(private readonly request: (() => Promise<ScreenLock>) | undefined,
    private readonly report: (state: ScreenLockState) => void) {}

  update(enabled: boolean, connecting: boolean, visible: boolean): void {
    const active = enabled && connecting && visible;
    if (active === this.active) return;
    this.active = active;
    const expected = ++this.generation;
    const previous = this.sentinel;
    this.sentinel = undefined;
    if (previous) void previous.release().catch(() => {});
    if (!active) { this.report('idle'); return; }
    if (!this.request) { this.report('unavailable'); return; }
    this.report('requesting');
    void this.acquire(expected);
  }

  private async acquire(expected: number): Promise<void> {
    try {
      const sentinel = await this.request!();
      // A pending request can finish after hiding, connecting or opting out.
      if (expected !== this.generation || !this.active) {
        await sentinel.release().catch(() => {});
        return;
      }
      if (sentinel.released) { this.report('released'); return; }
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.sentinel !== sentinel) return;
        this.sentinel = undefined;
        this.report('released');
        // Do not repeatedly ask after the system revokes a lock to save power.
      }, { once: true });
      this.report('held');
    } catch {
      // OS errors can contain device details. No raw exception is logged.
      if (expected === this.generation && this.active) this.report('unavailable');
    }
  }
}
