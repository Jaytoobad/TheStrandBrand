import { describe, it, expect, vi, beforeEach } from 'vitest';
import { HealthChecker } from '../lib/health-checker.js';

describe('HealthChecker', () => {
  let healthChecker;
  const config = {
    siteUrl: 'https://example.com',
    healthChecks: {
      urls: [
        { path: '/', name: 'home', critical: true },
        { path: '/shop', name: 'shop', critical: true },
        { path: '/product/test', name: 'product', critical: true, expectRedirect: true },
        { path: '/cart', name: 'cart', critical: true },
        { path: '/checkout', name: 'checkout', critical: true },
      ],
      timeoutMs: 5000,
      retries: 1,
      retryDelayMs: 100,
    },
  };

  beforeEach(() => {
    healthChecker = new HealthChecker({ config });
    vi.resetAllMocks();
  });

  it('returns success for healthy HTTP 200 response', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
    });

    const result = await healthChecker.checkUrl({
      url: 'https://example.com/',
      name: 'home',
      critical: true,
      timeoutMs: 5000,
    });

    expect(result.success).toBe(true);
    expect(result.status).toBe(200);
    expect(result.error).toBeNull();
  });

  it('returns failure for HTTP 500', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
    });

    const result = await healthChecker.checkUrl({
      url: 'https://example.com/',
      name: 'home',
      critical: true,
      timeoutMs: 5000,
    });

    expect(result.success).toBe(false);
    expect(result.status).toBe(500);
    expect(result.error).toBe('HTTP 500');
  });

  it('handles network timeout', async () => {
    global.fetch = vi.fn().mockImplementation(() => 
      new Promise((_, reject) => setTimeout(() => reject(new DOMException('timeout', 'AbortError')), 100))
    );

    const result = await healthChecker.checkUrl({
      url: 'https://example.com/',
      name: 'home',
      critical: true,
      timeoutMs: 50,
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe('timeout');
  });

  it('handles network error', async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error('Network error'));

    const result = await healthChecker.checkUrl({
      url: 'https://example.com/',
      name: 'home',
      critical: true,
      timeoutMs: 5000,
    });

    expect(result.success).toBe(false);
    expect(result.error).toBe('Network error');
  });

  it('accepts redirect as success when expectRedirect is true', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 302,
    });

    const result = await healthChecker.checkUrl({
      url: 'https://example.com/product/test',
      name: 'product',
      critical: true,
      expectRedirect: true,
      timeoutMs: 5000,
    });

    expect(result.success).toBe(true);
  });

  it('rejects redirect when expectRedirect is false', async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 302,
    });

    const result = await healthChecker.checkUrl({
      url: 'https://example.com/',
      name: 'home',
      critical: true,
      expectRedirect: false,
      timeoutMs: 5000,
    });

    expect(result.success).toBe(false);
  });

  it('getSummary returns correct counts', async () => {
    global.fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce({ ok: false, status: 500 })
      .mockResolvedValueOnce({ ok: true, status: 200 });

    await healthChecker.runHealthChecks();
    const summary = healthChecker.getSummary();

    expect(summary.total).toBeGreaterThanOrEqual(3);
    expect(summary.passed).toBeGreaterThanOrEqual(2);
    expect(summary.failed).toBeGreaterThanOrEqual(1);
  });

  it('isHealthy returns true when no critical failures', async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: true, status: 200 });

    await healthChecker.runHealthChecks();
    expect(healthChecker.isHealthy()).toBe(true);
  });

  it('isHealthy returns false when critical failure exists', async () => {
    global.fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce({ ok: false, status: 500 });

    await healthChecker.runHealthChecks();
    expect(healthChecker.isHealthy()).toBe(false);
  });
});