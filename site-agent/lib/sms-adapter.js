// site-agent/lib/sms-adapter.js
// Pluggable SMS adapter interface. Supports SasuSync and a dry-run logger.

export class SmsAdapter {
  async send({ to, message, metadata = {} }) {
    throw new Error('send() must be implemented by subclass');
  }

  async sendBulk({ recipients, message, metadata = {} }) {
    const results = [];
    for (const to of recipients) {
      results.push(await this.send({ to, message, metadata }));
    }
    return results;
  }
}

function formatPhoneNumber(input) {
  if (!input) return null;
  const str = String(input).trim();
  // +233XXXXXXXXX -> 233XXXXXXXXX
  if (str.startsWith('+233')) return str.slice(1);
  // 0XXXXXXXXX -> 233XXXXXXXXX
  if (str.startsWith('0') && str.length === 10) return '233' + str.slice(1);
  // 233XXXXXXXXX (already correct)
  if (str.startsWith('233') && str.length === 12) return str;
  return null;
}

function isValidGhanaNumber(formatted) {
  if (!formatted) return false;
  return formatted.length === 12 && formatted.startsWith('233') && /^\d+$/.test(formatted);
}

function maskNumber(formatted) {
  if (!formatted || formatted.length !== 12) return 'invalid';
  return formatted.slice(0, 4) + '****' + formatted.slice(-4);
}

function validateSenderId(senderId) {
  if (!senderId) return { valid: false, reason: 'missing' };
  if (!/^[A-Za-z0-9]+$/.test(senderId)) return { valid: false, reason: 'non-alphanumeric' };
  if (senderId.length > 11) return { valid: false, reason: 'too long (max 11 chars)' };
  return { valid: true };
}

export class SasuSyncSmsAdapter extends SmsAdapter {
  constructor({ apiKey, senderId, baseUrl = 'https://sms.sasusync.com/api/v1', lowBalanceThreshold = 50, adminPhones = [], emailAlertFn = null, debug = false }) {
    super();
    if (!apiKey) throw new Error('SASUSYNC_API_KEY is required');
    const senderValidation = validateSenderId(senderId);
    if (!senderValidation.valid) {
      console.warn(`[SasuSync] Sender ID validation failed: ${senderValidation.reason}. Value: "${senderId}"`);
    }
    this.apiKey = apiKey;
    this.senderId = senderId;
    this.baseUrl = baseUrl;
    this.lowBalanceThreshold = lowBalanceThreshold;
    this.adminPhones = adminPhones;
    this.emailAlertFn = emailAlertFn;
    this.lowBalanceAlertedToday = false;
    this.lastBalanceAlertDate = null;
    this.debug = debug;
  }

  async sendWithRetry({ to, message, metadata = {} }, maxRetries = 3) {
    const formattedTo = formatPhoneNumber(to);
    if (!isValidGhanaNumber(formattedTo)) {
      throw new Error(`Invalid phone number format: ${to}`);
    }

    const payload = {
      sender: this.senderId,
      recipients: [formattedTo],
      message: String(message).slice(0, 1600),
    };

    let lastError;
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 15000);
        const response = await fetch(`${this.baseUrl}/send`, {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'X-API-Key': this.apiKey,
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

        if (this.debug) {
          const keys = Object.keys(data).map(k => `${k}:${typeof data[k]}`);
          console.log(`[SasuSync DEBUG] response keys: ${keys.join(', ')}`);
          if (data.data) {
            const subKeys = Object.keys(data.data).map(k => `${k}:${typeof data.data[k]}`);
            console.log(`[SasuSync DEBUG] data keys: ${subKeys.join(', ')}`);
          }
          if (data.balance) {
            const balKeys = Object.keys(data.balance).map(k => `${k}:${typeof data.balance[k]}`);
            console.log(`[SasuSync DEBUG] balance keys: ${balKeys.join(', ')}`);
          }
        }

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}: ${JSON.stringify(data)}`);
        }

        if (data.success !== true) {
          throw new Error(`API success=false: ${JSON.stringify(data)}`);
        }

        // Check low balance
        const remaining = data.balance?.remaining;
        if (typeof remaining === 'number') {
          await this.maybeAlertLowBalance(remaining);
        }

        return {
          success: true,
          to: formattedTo,
          maskedTo: maskNumber(formattedTo),
          provider: 'sasusync',
          metadata,
          jobId: data.data?.task_id ?? data.task_id,
          status: data.data?.status ?? data.status,
          balanceRemaining: remaining,
          response: data,
        };
      } catch (e) {
        lastError = e;
        if (attempt < maxRetries) {
          const backoffMs = 1000 * Math.pow(2, attempt - 1);
          await new Promise(r => setTimeout(r, backoffMs));
        }
      }
    }

    // All retries exhausted - alert admin
    await this.alertAdminFailure(to, message, lastError);
    throw lastError;
  }

  async send({ to, message, metadata = {} }) {
    return this.sendWithRetry({ to, message, metadata });
  }

  async maybeAlertLowBalance(remaining) {
    const today = new Date().toISOString().slice(0, 10);
    if (remaining < this.lowBalanceThreshold && this.lastBalanceAlertDate !== today) {
      this.lastBalanceAlertDate = today;
      const msg = `[SasuSync] LOW BALANCE: ${remaining} credits remaining (threshold: ${this.lowBalanceThreshold})`;
      console.warn(msg);
      if (this.emailAlertFn) {
        try {
          await this.emailAlertFn({ subject: 'SasuSync Low Balance Alert', body: msg });
        } catch (e) {
          console.error('[SasuSync] Failed to send email alert:', e.message);
        }
      }
    }
  }

  async alertAdminFailure(to, message, error) {
    const msg = `[SasuSync] SMS SEND FAILED after retries: to=${maskNumber(formatPhoneNumber(to))}, error=${error.message}`;
    console.error(msg);
    if (this.emailAlertFn) {
      try {
        await this.emailAlertFn({ subject: 'SasuSync SMS Send Failure', body: msg });
      } catch (e) {
        console.error('[SasuSync] Failed to send email alert:', e.message);
      }
    }
  }
}

export class DryRunSmsAdapter extends SmsAdapter {
  constructor({ logPrefix = '[DRY-RUN SMS]' } = {}) {
    super();
    this.logPrefix = logPrefix;
    this.sentMessages = [];
  }

  async send({ to, message, metadata = {} }) {
    const formattedTo = formatPhoneNumber(to);
    const maskedTo = maskNumber(formattedTo);

    const record = {
      to: formattedTo,
      maskedTo,
      message: String(message).slice(0, 1600),
      metadata,
      timestamp: new Date().toISOString(),
      provider: 'dry-run',
    };

    this.sentMessages.push(record);
    console.log(`${this.logPrefix} to=${maskedTo} message="${record.message}" metadata=${JSON.stringify(metadata)}`);

    return { success: true, ...record };
  }

  getSentMessages() {
    return this.sentMessages;
  }

  clear() {
    this.sentMessages = [];
  }
}

export function createSmsAdapter(config) {
  const provider = (config.sms?.provider || 'dry-run').trim().toLowerCase();
  const apiKey = config.sms?.apiKey || '';

  // The real SasuSync adapter is only used when SMS_PROVIDER === 'sasusync'
  // AND SASUSYNC_API_KEY is set. A missing key never crashes the agent: it
  // falls back to the dry-run adapter and logs a warning so the owner can
  // see that SMS is not live.
  if (provider === 'sasusync' && apiKey) {
    return new SasuSyncSmsAdapter({
      apiKey: config.sms.apiKey,
      senderId: config.sms.senderId,
      baseUrl: config.sms.baseUrl,
      lowBalanceThreshold: config.sms.lowBalanceThreshold,
      adminPhones: [config.sms.adminPhone, config.sms.alternateAdminPhone].filter(Boolean),
      emailAlertFn: config.sms.emailAlertFn,
      debug: config.sms.debug === true,
    });
  }

  if (provider === 'sasusync') {
    console.warn('[sms-adapter] SMS_PROVIDER=sasusync but SASUSYNC_API_KEY is not set; using dry-run adapter (no SMS will be sent)');
  } else {
    console.log(`[sms-adapter] SMS provider is "${provider}"; using dry-run adapter (no SMS will be sent)`);
  }
  return new DryRunSmsAdapter();
}

export { formatPhoneNumber, isValidGhanaNumber, maskNumber, validateSenderId };

export default { SmsAdapter, SasuSyncSmsAdapter, DryRunSmsAdapter, createSmsAdapter, formatPhoneNumber, isValidGhanaNumber, maskNumber, validateSenderId };