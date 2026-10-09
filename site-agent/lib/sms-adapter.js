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

export class SasuSyncSmsAdapter extends SmsAdapter {
  constructor({ apiKey, senderId, baseUrl = 'https://sms.sasusync.com/api/v1' }) {
    super();
    if (!apiKey) throw new Error('SASUSYNC_API_KEY is required');
    if (!senderId) throw new Error('SASUSYNC_SENDER_ID is required');
    this.apiKey = apiKey;
    this.senderId = senderId;
    this.baseUrl = baseUrl;
  }

  async send({ to, message, metadata = {} }) {
    // Sanitize input - treat as untrusted data
    const safeTo = String(to).slice(0, 20);
    const safeMessage = String(message).slice(0, 1600);
    const safeSender = String(this.senderId).slice(0, 11);

    const response = await fetch(`${this.baseUrl}/send`, {
      method: 'POST',
      headers: {
        'X-API-Key': this.apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: safeSender,
        message: safeMessage,
        recipients: [safeTo],
      }),
    });

    const responseText = await (response.text ? response.text() : Promise.resolve(''));
    let data;
    try {
      data = JSON.parse(responseText);
    } catch {
      data = { raw: responseText };
    }

    if (!response.ok) {
      throw new Error(`SasuSync SMS failed (${response.status}): ${JSON.stringify(data)}`);
    }

    return { success: true, to: safeTo, provider: 'sasusync', metadata, response: data };
  }
}

export class DryRunSmsAdapter extends SmsAdapter {
  constructor({ logPrefix = '[DRY-RUN SMS]' } = {}) {
    super();
    this.logPrefix = logPrefix;
    this.sentMessages = []; // For testing
  }

  async send({ to, message, metadata = {} }) {
    const safeTo = String(to).slice(0, 20);
    const safeMessage = String(message).slice(0, 1600);

    const record = {
      to: safeTo,
      message: safeMessage,
      metadata,
      timestamp: new Date().toISOString(),
      provider: 'dry-run',
    };

    this.sentMessages.push(record);
    console.log(`${this.logPrefix} to=${safeTo} message="${safeMessage}" metadata=${JSON.stringify(metadata)}`);

    return { success: true, ...record };
  }

  // Test helper
  getSentMessages() {
    return this.sentMessages;
  }

  clear() {
    this.sentMessages = [];
  }
}

export function createSmsAdapter(config) {
  if (config.sms.provider === 'sasusync') {
    return new SasuSyncSmsAdapter({
      apiKey: config.sms.apiKey,
      senderId: config.sms.senderId,
      baseUrl: config.sms.baseUrl,
    });
  }
  return new DryRunSmsAdapter();
}

export default { SmsAdapter, SasuSyncSmsAdapter, DryRunSmsAdapter, createSmsAdapter };