// site-agent/lib/health-checker.js
// Health checks for key pages and services.

export class HealthChecker {
  constructor({ config, supabaseClient = null }) {
    this.config = config;
    this.supabase = supabaseClient;
    this.results = [];
  }

  async checkUrl({ url, name, critical = true, expectRedirect = false, timeoutMs = 10000 }) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const start = Date.now();

    try {
      const response = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        redirect: 'manual',
        headers: { 'User-Agent': 'SiteReliabilityAgent/1.0' },
      });
      clearTimeout(timeout);
      const latency = Date.now() - start;

      const success = (response.status >= 200 && response.status < 300) || (expectRedirect && (response.status === 301 || response.status === 302));
      return {
        name,
        url,
        success,
        critical,
        status: response.status,
        latency,
        timestamp: new Date().toISOString(),
        error: success ? null : `HTTP ${response.status}`,
      };
    } catch (e) {
      clearTimeout(timeout);
      return {
        name,
        url,
        success: false,
        critical,
        status: 0,
        latency: Date.now() - start,
        timestamp: new Date().toISOString(),
        error: e.name === 'AbortError' ? 'timeout' : e.message,
      };
    }
  }

  async runHealthChecks() {
    const { siteUrl, healthChecks } = this.config;
    this.results = [];

    // Check key pages
    for (const check of healthChecks.urls) {
      const url = `${siteUrl}${check.path}`;
      const result = await this.checkUrl({
        url,
        name: check.name,
        critical: check.critical,
        expectRedirect: check.expectRedirect,
        timeoutMs: healthChecks.timeoutMs,
      });
      this.results.push(result);
    }

    // Check Supabase connection if configured
    if (this.supabase) {
      try {
        const { error } = await this.supabase.from('products').select('id').limit(1);
        this.results.push({
          name: 'supabase-db',
          success: !error,
          critical: true,
          latency: 0,
          timestamp: new Date().toISOString(),
          error: error?.message || null,
        });
      } catch (e) {
        this.results.push({
          name: 'supabase-db',
          success: false,
          critical: true,
          latency: 0,
          timestamp: new Date().toISOString(),
          error: e.message,
        });
      }
    }

    return this.results;
  }

  getFailedChecks() {
    return this.results.filter(r => !r.success);
  }

  getCriticalFailures() {
    return this.results.filter(r => !r.success && r.critical);
  }

  isHealthy() {
    return this.getCriticalFailures().length === 0;
  }

  getSummary() {
    const total = this.results.length;
    const passed = this.results.filter(r => r.success).length;
    const failed = total - passed;
    const criticalFailed = this.getCriticalFailures().length;
    return { total, passed, failed, criticalFailed, healthy: criticalFailed === 0 };
  }
}

export default HealthChecker;