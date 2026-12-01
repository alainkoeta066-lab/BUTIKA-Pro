import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VALIDATION_DELAY_MS, waitMinimumDelay } from '../../hooks/useDelayedValidation';

describe('delayedValidation (2s pre-validation helper)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fixes the standard validation delay at 2000ms (2s)', () => {
    expect(VALIDATION_DELAY_MS).toBe(2000);
  });

  it('waits the remaining duration up to 2000ms when operation finishes earlier', async () => {
    const start = Date.now();
    vi.advanceTimersByTime(500);

    let resolved = false;
    const pending = waitMinimumDelay(start).then(() => {
      resolved = true;
    });

    await vi.advanceTimersByTimeAsync(1499);
    expect(resolved).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    await pending;
    expect(resolved).toBe(true);
  });

  it('resolves immediately if elapsed time already exceeds 2000ms', async () => {
    const start = Date.now();
    vi.advanceTimersByTime(2500);

    let resolved = false;
    await waitMinimumDelay(start).then(() => {
      resolved = true;
    });
    expect(resolved).toBe(true);
  });
});
