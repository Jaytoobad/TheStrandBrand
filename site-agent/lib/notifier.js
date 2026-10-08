// site-agent/lib/notifier.js
// SMS notification manager with deduplication and caps.

import crypto from 'crypto';

export class Notifier {
  constructor({ config, smsAdapter, stateManager }) {
    this.config = config;
    this.sms = smsAdapter;
    this.state = stateManager;
    this.dailySmsCount = 0;
  }

  async sendAdminAlert(incident, type, details = {}) {
    const phones = [
      this.config.sms.adminPhone,
      this.config.sms.alternateAdminPhone,
    ].filter(Boolean);

    const message = this.buildAdminMessage(incident, type, details);
    const results = [];

    for (const phone of phones) {
      const phoneType = phone === this.config.sms.adminPhone ? 'primary' : 'alternate';
      const key = `${incident.id}-${phoneType}-${type}`;

      // Check if already sent
      if (this.state.wasAdminSmsSent(incident.id, key)) {
        console.log(`[${incident.id}] Admin SMS already sent to ${phoneType} for ${type}`);
        continue;
      }

      // Check daily cap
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

    return results;
  }

  async sendCustomerAlerts(incident, customers, type) {
    if (customers.length === 0) return [];

    // Check if already sent "down" for this incident
    if (type === 'down') {
      const alreadySent = customers.some(c => this.state.wasCustomerSmsSent(incident.id, 'down', c.hash));
      if (alreadySent) {
        console.log(`[${incident.id}] Customer "down" SMS already sent for this incident`);
        return [];
      }
    }

    // Check if "fixed" SMS should be sent (only if "down" was sent)
    if (type === 'fixed') {
      const downSent = customers.some(c => this.state.wasCustomerSmsSent(incident.id, 'down', c.hash));
      if (!downSent) {
        console.log(`[${incident.id}] No "down" SMS sent, skipping "fixed"`);
        return [];
      }
    }

    // Apply caps
    const limited = customers.slice(0, this.config.sms.maxRecipientsPerIncident);
    const message = this.buildCustomerMessage(type);
    const results = [];

    for (const customer of limited) {
      // Check daily cap
      if (!this.state.checkDailyCap('smsCount', this.config.sms.dailySmsCap)) {
        console.warn(`[${incident.id}] Daily SMS cap reached, stopping customer alerts`);
        break;
      }

      // Check if already sent to this recipient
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

  buildCustomerMessage(type) {
    const templates = {
      down: 'TheStrandBrand: Our website is temporarily down. We\'re fixing it now and will update you shortly. Sorry for the inconvenience.',
      fixed: 'TheStrandBrand: Good news! Our website is working again. Thank you for your patience.',
    };
    return templates[type] || '';
  }

  async getAffectedCustomers(incident) {
    // Query Supabase for customers with recent/open orders who have phone numbers and opted in
    // This is a placeholder - would use actual Supabase client
    if (!this.config.supabase.url || !this.config.supabase.serviceRoleKey) {
      console.log('Supabase not configured, cannot fetch customer list');
      return [];
    }

    // In real implementation:
    // 1. Query orders from last N days (config.sms.customerOrderWindowDays)
    // 2. Filter for customers with phone numbers and sms_opt_in = true
    // 3. Hash phone numbers for privacy (never log raw numbers)
    // 4. Return array of { phone, hash }

    // For now, return empty - would be implemented with actual Supabase query
    return [];
  }

  // Hash phone number for privacy (consistent but not reversible)
  hashPhone(phone) {
    return crypto.createHash('sha256').update(phone).digest('hex').slice(0, 16);
  }
}

export default Notifier;