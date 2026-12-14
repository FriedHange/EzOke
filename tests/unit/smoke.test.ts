import { describe, expect, it } from 'vitest';

describe('Phase 0 workspace smoke check', () => {
  it('provides jsdom and fake-indexeddb globals', () => {
    expect(typeof document).toBe('object');
    expect(typeof indexedDB).toBe('object');
  });
});
