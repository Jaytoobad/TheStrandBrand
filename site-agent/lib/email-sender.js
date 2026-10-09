// site-agent/lib/email-sender.js
// Brevo transactional email sender for site-agent alerts.
// Uses the same API pattern as supabase/functions/_shared/order-notifications.ts

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
const DEFAULT_FROM_NAME = 'StrandBrand Alerts';
const MAX_RETRIES = 3;
const BASE_BACKOFF_MS = 1000;

function maskEmail(email) {
  if (!email || !email.includes('@')) return 'invalid';
  const [local, domain] = email.split('@');
  const maskedLocal = local.length <= 2 ? '**' : local.slice(0, 2) + '***' + local.slice(-1);
  return `${maskedLocal}@${domain}`;
}

function formatAccraTime(date = new Date()) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Accra',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date).replace(',', '');
}

export class BrevoEmailSender {
  constructor({ apiKey, fromEmail, fromName = DEFAULT_FROM_NAME, adminEmails = [], dryRun = false } = {}) {
    this.apiKey = apiKey;
    this.fromEmail = fromEmail;
    this.fromName = fromName;
    this.adminEmails = adminEmails;
    // Force dry-run if required config missing
    const hasRequiredConfig = apiKey && fromEmail && adminEmails.length > 0;
    this.dryRun = dryRun || !hasRequiredConfig;

    if (!this.dryRun) {
      if (!apiKey) throw new Error('BREVO_AGENT_API_KEY is required');
      if (!fromEmail) throw new Error('EMAIL_FROM is required');
      if (!adminEmails.length) throw new Error('ADMIN_EMAILS is required (comma-separated)');
    }
  }

  async send({ to, subject, body }) {
    if (this.dryRun) {
      const recipients = Array.isArray(to) ? to : [to];
      const maskedTo = recipients.map(maskEmail).join(', ');
      console.log(`[DRY-RUN EMAIL] to=${maskedTo} subject="${subject}"`);
      return { success: true, dryRun: true, messageId: 'dry-run' };
    }

    const htmlContent = this.buildHtmlBody(body);
    const textContent = this.stripHtml(htmlContent);

    const recipients = Array.isArray(to) ? to : [to];
    const payload = {
      sender: this.fromName ? { email: this.fromEmail, name: this.fromName } : { email: this.fromEmail },
      to: recipients.map(email => ({ email })),
      subject,
      htmlContent,
      textContent,
    };

    let lastError;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        const response = await fetch(BREVO_API_URL, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'api-key': this.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });
        clearTimeout(timeout);

        const responseText = await response.text();
        let data;
        try {
          data = JSON.parse(responseText);
        } catch {
          data = { raw: responseText };
        }

        if (!response.ok) {
          const errorMsg = `Brevo HTTP ${response.status}: ${JSON.stringify(data).slice(0, 200)}`;
          throw new Error(errorMsg);
        }

        return { success: true, messageId: data.messageId, dryRun: false };
      } catch (e) {
        lastError = e;
        if (attempt < MAX_RETRIES) {
          const backoffMs = BASE_BACKOFF_MS * Math.pow(2, attempt - 1);
          await new Promise(r => setTimeout(r, backoffMs));
        }
      }
    }

    console.error(`[BrevoEmailSender] FAILED after ${MAX_RETRIES} attempts:`, lastError?.message);
    return { success: false, error: lastError?.message, dryRun: false };
  }

  buildHtmlBody(body) {
    const lines = String(body).split('\n').filter(l => l.trim());
    return `
<!DOCTYPE html>
<html><body style="font-family:system-ui,sans-serif;line-height:1.5;color:#111;">
  <div style="max-width:600px;margin:0 auto;padding:20px;">
    <h2 style="color:#c00;margin:0 0 16px;">StrandBrand Site Alert</h2>
    <pre style="background:#f5f5f5;padding:16px;border-radius:4px;overflow:auto;">${lines.join('<br>')}</pre>
    <hr style="border:none;border-top:1px solid #eee;margin:16px 0;">
    <small style="color:#666;">This is an automated alert from the Site Reliability Agent.</small>
  </div>
</body></html>`.trim();
  }

  stripHtml(html) {
    return html.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  }

  // Convenience method for alert emails
  async sendAlert({ subject, incidentId, severity, trigger, time, action }) {
    const body = `
Incident: ${incidentId}
Severity: ${severity}
Affected page: ${trigger}
Time (Accra): ${time}
Suggested action: ${action}
`.trim();

    return this.send({ to: this.adminEmails, subject, body });
  }
}

function createEmailSender(config) {
  const emailConfig = config.email || {};
  const apiKey = emailConfig.apiKey;
  const fromEmail = emailConfig.fromEmail;
  const fromName = emailConfig.fromName;
  const adminEmails = emailConfig.adminEmails || [];
  const dryRun = emailConfig.dryRun || !apiKey;

  if (dryRun) {
    console.warn('[email-sender] DRY-RUN mode: BREVO_AGENT_API_KEY not set. Email alerts will be logged only.');
    console.warn('[email-sender] Silent alerts: SMS send failure, SMS low balance, incident confirmed, rollback failed, needs-human, critical issues');
  }

  return new BrevoEmailSender({ apiKey, fromEmail, fromName, adminEmails, dryRun });
}

export { BrevoEmailSender, createEmailSender, maskEmail, formatAccraTime };
export default { BrevoEmailSender, createEmailSender };