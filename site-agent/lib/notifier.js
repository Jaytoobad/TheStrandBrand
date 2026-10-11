// site-agent/lib/notifier.js
// SMS and email notification manager with deduplication and caps.

import crypto from 'crypto';
import { createGatewayClientFromEnv } from './gateway-client.js';

export class Notifier {
  constructor({ config, smsAdapter, stateManager, emailSender = null, supabaseClient = null, gatewayClient = null }) {
    this.config = config;
    this.sms = smsAdapter;
    this.email = emailSender;
    this.state = stateManager;
    this.supabase = supabaseClient;
    this.gateway = gatewayClient ?? createGatewayClientFromEnv();
    this.dailySmsCount = 0;
  }

  async sendAdminAlert(incident, type, details = {}) {
    const phones = [
      this.config.sms.adminPhone,
      this.config.sms.alternateAdminPhone,
    ].filter(Boolean);

    const message = this.buildAdminMessage(incident, type, details);
    const results = [];

    // SMS sending
    for (const phone of phones) {
      const phoneType = phone === this.config.sms.adminPhone ? 'primary' : 'alternate';
      const key = `${incident.id}-${phoneType}-${type}`;

      if (this.state.wasAdminSmsSent(incident.id, key)) {
        console.log(`[${incident.id}] Admin SMS already sent to ${phoneType} for ${type}`);
        continue;
      }

      if (!this.state.checkDailyCap('smsCount', this.config.sms.dailySmsCap)) {
        console.warn(`[${incident.id}] Daily SMS cap reached, skipping admin alert`);
        break;
      }

      try {
        await this.sms.send({ to: phone, message, metadata: { incidentId: incident.id, type, phoneType } });
        this.state.markAdminSmsSent(incident.id, key);
        this.state.incrementDailyCounter('smsCount');
        results.push({ phoneType, success: true });
      } catch (e) {
        console.error(`[${incident.id}] Failed to send admin SMS to ${phoneType}:`, e.message);
        results.push({ phoneType, success: false, error: e.message });
      }
    }

    // Email alerts for critical types
    const emailTypes = ['confirmed', 'rolled_back', 'needs_human', 'needs_approval', 'fixed'];
    if (this.email && emailTypes.includes(type)) {
      try {
        const subject = this.buildEmailSubject(incident, type);
        const body = this.buildEmailBody(incident, type, details);
        await this.email.send({ to: this.config.sms.adminPhone, subject, body });
        console.log(`[${incident.id}] Admin email sent for ${type}`);
      } catch (e) {
        console.error(`[${incident.id}] Failed to send admin email for ${type}:`, e.message);
      }
    }

    return results;
  }

  async sendCustomerAlerts(incident, customers, type) {
    // Kill switch: never send customer SMS unless explicitly enabled.
    if (!this.config.sms?.customerSmsEnabled) {
      console.log('customer SMS disabled');
      return [];
    }
    if (customers.length === 0) return [];

    if (type === 'down') {
      const alreadySent = customers.some(c => this.state.wasCustomerSmsSent(incident.id, 'down', c.hash));
      if (alreadySent) {
        console.log(`[${incident.id}] Customer "down" SMS already sent for this incident`);
        return [];
      }
    }

    if (type === 'fixed') {
      const downSent = customers.some(c => this.state.wasCustomerSmsSent(incident.id, 'down', c.hash));
      if (!downSent) {
        console.log(`[${incident.id}] No "down" SMS sent, skipping "fixed"`);
        return [];
      }
    }

    const limited = customers.slice(0, this.config.sms.maxRecipientsPerIncident);
    const message = this.buildCustomerMessage(type);
    const results = [];

    for (const customer of limited) {
      if (!this.state.checkDailyCap('smsCount', this.config.sms.dailySmsCap)) {
        console.warn(`[${incident.id}] Daily SMS cap reached, stopping customer alerts`);
        break;
      }

      if (this.state.wasCustomerSmsSent(incident.id, type, customer.hash)) {
        continue;
      }

      try {
        await this.sms.send({ to: customer.phone, message, metadata: { incidentId: incident.id, type, customerHash: customer.hash } });
        this.state.markCustomerSmsSent(incident.id, type, customer.hash);
        this.state.incrementDailyCounter('smsCount');
        results.push({ hash: customer.hash, success: true });
      } catch (e) {
        console.error(`[${incident.id}] Failed to send customer SMS:`, e.message);
        results.push({ hash: customer.hash, success: false, error: e.message });
      }
    }

    return results;
  }

  buildAdminMessage(incident, type, details = {}) {
    const templates = {
      detected: `🚨 [${incident.id}] INCIDENT DETECTED: ${incident.trigger} failing (${incident.consecutiveFailures}x). ${details.url || ''}`,
      confirmed: `⚠️ [${incident.id}] INCIDENT CONFIRMED: ${incident.trigger} down. Severity: ${incident.severity}. Protected: ${incident.protectedArea ? 'YES' : 'NO'}`,
      analyzing: `🔍 [${incident.id}] ANALYSIS: ${details.cause || 'Analyzing...'}. Solution: ${details.solution || 'TBD'}`,
      fixing: `🔧 [${incident.id}] FIX STARTED: ${details.action || 'Applying fix...'}`,
      fixed: `✅ [${incident.id}] FIXED: ${incident.trigger} recovered. Action: ${details.action || 'unknown'}`,
      rolled_back: `↩️ [${incident.id}] ROLLED BACK: ${incident.trigger} restored via rollback.`,
      needs_human: `👤 [${incident.id}] NEEDS HUMAN: Protected area (${details.area || 'unknown'}). Fix prepared on branch.`,
      needs_approval: `⏳ [${incident.id}] AWAITING APPROVAL: Protected area fix ready for review.`,
    };
    return templates[type] || `[${incident.id}] ${type}: ${JSON.stringify(details)}`;
  }

  buildEmailSubject(incident, type) {
    const prefix = type === 'needs_human' || type === 'needs_approval' ? '🔴 CRITICAL' : '🟠 ALERT';
    return `${prefix} [${incident.id}] ${type.toUpperCase()}: ${incident.trigger}`;
  }

  buildEmailBody(incident, type, details = {}) {
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Accra',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false,
    }).format(new Date()).replace(',', '');

    const lines = [
      `Incident: ${incident.id}`,
      `Severity: ${incident.severity}`,
      `Affected page: ${incident.trigger}`,
      `Time (Accra): ${time}`,
    ];

    if (details.cause) lines.push(`Cause: ${details.cause}`);
    if (details.solution) lines.push(`Solution: ${details.solution}`);
    if (details.action) lines.push(`Action taken: ${details.action}`);
    if (details.area) lines.push(`Area: ${details.area}`);
    if (incident.protectedArea) lines.push('Protected area: YES (requires approval)');

    const actionMap = {
      confirmed: 'Investigate immediately',
      fixed: 'Monitor for regression',
      rolled_back: 'Verify rollback stability',
      needs_human: 'Review fix branch and approve/reject deployment',
      needs_approval: 'Approve or reject the prepared fix',
    };
    lines.push(`Suggested action: ${actionMap[type] || 'Review incident details'}`);

    return lines.join('\n');
  }

  buildCustomerMessage(type) {
    const templates = {
      down: 'TheStrandBrand: Our website is temporarily down. We\'re fixing it now and will update you shortly. Sorry for the inconvenience.',
      fixed: 'TheStrandBrand: Good news! Our website is working again. Thank you for your patience.',
    };
    return templates[type] || '';
  }

  async getAffectedCustomers(incident) {
    // Kill switch: never fetch customer phones unless explicitly enabled.
    if (!this.config.sms?.customerSmsEnabled) {
      console.log('customer SMS disabled');
      return [];
    }
    // Prefer the gateway client (narrow token, no service-role key in CI).
    // Fall back to legacy direct Supabase client for backward compatibility.
    // If neither is configured, return empty (dry-run / tests).
    if (this.gateway.enabled) {
      return this.getAffectedCustomersViaGateway(incident);
    }
    if (!this.config.supabase.url || !this.config.supabase.serviceRoleKey || !this.supabase) {
      console.log('Supabase not configured, cannot fetch customer list');
      return [];
    }
    return this.getAffectedCustomersDirect(incident);
  }

  async getAffectedCustomersViaGateway(incident) {
    const days = this.config.sms.customerOrderWindowDays || 30;
    const cap = this.config.sms.maxRecipientsPerIncident || 100;
    try {
      const { phones } = await this.gateway.recentCustomerPhones(days, cap);
      const optOut = new Set(
        (this.config.sms.optOutPhones || [])
          .map(p => String(p).trim())
          .filter(Boolean),
      );
      const seen = new Set();
      const customers = [];
      for (const phone of phones || []) {
        const normalized = String(phone || '').trim();
        if (!normalized || seen.has(normalized) || optOut.has(normalized)) continue;
        seen.add(normalized);
        customers.push({ phone: normalized, hash: this.hashPhone(normalized) });
      }
      return customers;
    } catch (e) {
      console.error('Failed to fetch affected customers via gateway:', e.message);
      return [];
    }
  }

  async getAffectedCustomersDirect(incident) {
    // Minimal read: ONLY customer_phone of orders created within
    // the configured window (default 30 days). No emails, names or
    // order contents are fetched. Server-side filter + limit.
    const days = this.config.sms.customerOrderWindowDays || 30;
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
    const cap = this.config.sms.maxRecipientsPerIncident || 100;

    const { data, error } = await this.supabase
      .from('orders')
      .select('customer_phone')
      .gte('created_at', cutoff)
      .limit(cap);

    if (error) {
      console.error('Failed to fetch affected customers:', error.message);
      return [];
    }

    // Opt-out list (SMS_OPT_OUT_PHONES) is always honoured, and
    // duplicates are collapsed so one customer gets one SMS.
    const optOut = new Set(
      (this.config.sms.optOutPhones || [])
        .map(p => String(p).trim())
        .filter(Boolean),
    );
    const seen = new Set();
    const customers = [];
    for (const row of data || []) {
      const phone = String(row.customer_phone || '').trim();
      if (!phone || seen.has(phone) || optOut.has(phone)) continue;
      seen.add(phone);
      customers.push({ phone, hash: this.hashPhone(phone) });
    }
    return customers;
  }

  hashPhone(phone) {
    return crypto.createHash('sha256').update(phone).digest('hex').slice(0, 16);
  }
}

export default Notifier;