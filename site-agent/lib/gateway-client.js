// site-agent/lib/gateway-client.js
// Small client for the site-agent-gateway Edge Function.
// Uses SITE_AGENT_GATEWAY_URL and SITE_AGENT_GATEWAY_TOKEN env vars.
// Falls back to local-file state when unset (tests, dry-run, simulate).

export class GatewayClient {
  constructor({ baseUrl = '', token = '' } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '');
    this.token = token;
    this.enabled = Boolean(this.baseUrl && this.token);
  }

  async _request(action, payload) {
    if (!this.enabled) {
      throw new Error('Gateway not configured');
    }
    const res = await fetch(`${this.baseUrl}/functions/v1/site-agent-gateway`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${this.token}`,
      },
      body: JSON.stringify({ action, ...payload }),
    });
    if (!res.ok) {
      const text = await res.text();
      let data;
      try { data = JSON.parse(text); } catch { data = { error: text }; }
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      err.code = data.error;
      throw err;
    }
    return res.json();
  }

  // KV operations
  async kvGet(key) {
    return this._request('kv_get', { key });
  }

  async kvUpsert(key, value, expectedVersion) {
    return this._request('kv_upsert', { key, value, expectedVersion });
  }

  // Incident operations
  async incidentGet(id) {
    return this._request('incident_get', { id });
  }

  async incidentList(status) {
    return this._request('incident_list', { status });
  }

  async incidentCreate(data) {
    return this._request('incident_create', { data });
  }

  async incidentUpdate(id, data, expectedVersion) {
    return this._request('incident_update', { id, data, expectedVersion });
  }

  // Customer phones (minimal read)
  async recentCustomerPhones(days, limit) {
    return this._request('recent_customer_phones', { days, limit });
  }
}

export function createGatewayClientFromEnv() {
  return new GatewayClient({
    baseUrl: process.env.SITE_AGENT_GATEWAY_URL || '',
    token: process.env.SITE_AGENT_GATEWAY_TOKEN || '',
  });
}

export default GatewayClient;