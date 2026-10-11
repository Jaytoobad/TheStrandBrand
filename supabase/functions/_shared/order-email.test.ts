// Regression tests for the order-confirmation email path
// (sendOrderEmail in order-notifications.ts).
//
// error_reports id 41: "Brevo email provider returned 404: Invalid
// route/method passed" (5 occurrences, last 2026-10-10). Cause: the
// call went to the non-existent route /v3/smtpEmail (commit 7c6ceec);
// fixed to /v3/smtp/email in 4e5a667. These tests pin the endpoint,
// method, headers and payload shape so it cannot regress.
//
// Follows the repo's test convention: the functions are copied here
// because the real module imports https://esm.sh/... at top level,
// which vitest cannot resolve. Keep the copy in sync with the source.
// All network is mocked; no email is ever sent.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const mockEnv: Record<string, string> = {
  BREVO_API_KEY: 'test-key',
  ORDER_NOTIFICATION_FROM_EMAIL: 'StrandBrand <orders@thestrandbrand.com>',
  PUBLIC_SITE_URL: 'https://thestrandbrand.com',
};

function getEnv(key: string): string | undefined {
  return mockEnv[key];
}

// Mock of the error-reporting helper (the real one talks to Supabase).
const reportedErrors: { message: string; context: Record<string, unknown> }[] = [];
async function reportNotificationError(message: string, context = {}) {
  reportedErrors.push({ message, context });
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// --- copy of sendOrderEmail (order-notifications.ts) ---
async function sendOrderEmail(order: any, items: any[]) {
  const apiKey = getEnv('BREVO_API_KEY');
  const from = getEnv('ORDER_NOTIFICATION_FROM_EMAIL');
  if (!apiKey || !from) {
    await reportNotificationError('BREVO secrets not set — order confirmation email was skipped.', { order_number: order.order_number });
    return;
  }

  const itemRows = items.map((item) => {
    const variant = item.variant_summary ? ' (' + escapeHtml(item.variant_summary) + ')' : '';
    return '<li>' + escapeHtml(item.product_name) + variant + ' × ' + item.quantity + ' <strong>GH₵' + Number(item.subtotal).toFixed(2) + '</strong></li>';
  }).join('');
  const orderNumber = escapeHtml(order.order_number);
  const customerName = escapeHtml(order.customer_name);
  const siteUrl = (getEnv('PUBLIC_SITE_URL') || '').replace(/\/$/, '');
  const trackLink = siteUrl ? '<p><a href="' + escapeHtml(siteUrl) + '/track-order">Track your order</a></p>' : '';
  const html = '<p>Hello ' + customerName + ',</p><p>Your payment is confirmed and we have started preparing your custom made order.</p><p><strong>Order ' + orderNumber + '</strong></p><ul>' + itemRows + '</ul><p>Please allow 7-10 days for your order to be processed and prepared for dispatch. Delivery takes an additional 2–3 days.</p><p>Order total: <strong>GH₵' + Number(order.total).toFixed(2) + '</strong></p>' + trackLink + '<p>Thank you for choosing TheStrandBrand.</p>';

  const angleMatch = /^([^<]*)<\s*([^>]+)\s*>$/.exec(from.trim());
  const senderEmail = (angleMatch ? angleMatch[2] : from).trim();
  const senderName = angleMatch ? angleMatch[1].trim() : '';

  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender: senderName ? { email: senderEmail, name: senderName } : { email: senderEmail },
      to: [{ email: order.customer_email }],
      subject: 'Order ' + order.order_number + ' confirmed',
      htmlContent: html,
    }),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error('Brevo email provider returned ' + response.status + ': ' + detail.slice(0, 200));
  }
}

const sampleOrder = {
  order_number: 'TSB-20261011-001',
  customer_name: 'Ama Serwaa',
  customer_email: 'ama@example.com',
  total: 1250.0,
};

const sampleItems = [
  { product_name: 'Body Wave HD Wig', variant_summary: 'Length: 18"', quantity: 1, subtotal: 1250.0 },
];

describe('sendOrderEmail (Brevo regression tests)', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 201, text: async () => '{"messageId":"1"}' });
    vi.stubGlobal('fetch', fetchMock);
    reportedErrors.length = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls the correct Brevo route with POST (regression for error_reports 41)', async () => {
    await sendOrderEmail(sampleOrder, sampleItems);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(init.method).toBe('POST');
  });

  it('sends the api-key header and JSON content type', async () => {
    await sendOrderEmail(sampleOrder, sampleItems);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers['api-key']).toBe('test-key');
    expect(init.headers['Content-Type']).toBe('application/json');
  });

  it('splits "Name <email>" into sender name and email', async () => {
    await sendOrderEmail(sampleOrder, sampleItems);
    const [, init] = fetchMock.mock.calls[0];
    const payload = JSON.parse(init.body);
    expect(payload.sender).toEqual({ email: 'orders@thestrandbrand.com', name: 'StrandBrand' });
    expect(payload.to).toEqual([{ email: 'ama@example.com' }]);
    expect(payload.subject).toBe('Order TSB-20261011-001 confirmed');
    expect(payload.htmlContent).toContain('Ama Serwaa');
    expect(payload.htmlContent).toContain('Body Wave HD Wig');
    expect(payload.htmlContent).toContain('GH₵1250.00');
    // Field name is htmlContent, not html (part of the original 404 bug).
    expect(payload.html).toBeUndefined();
  });

  it('handles a plain email sender (no angle brackets)', async () => {
    mockEnv.ORDER_NOTIFICATION_FROM_EMAIL = 'orders@thestrandbrand.com';
    try {
      await sendOrderEmail(sampleOrder, sampleItems);
      const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
      expect(payload.sender).toEqual({ email: 'orders@thestrandbrand.com' });
    } finally {
      mockEnv.ORDER_NOTIFICATION_FROM_EMAIL = 'StrandBrand <orders@thestrandbrand.com>';
    }
  });

  it('throws with the provider status on a 404 response', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 404, text: async () => 'Invalid route/method passed' });
    await expect(sendOrderEmail(sampleOrder, sampleItems)).rejects.toThrow('Brevo email provider returned 404');
  });

  it('skips and reports when Brevo secrets are missing', async () => {
    delete mockEnv.BREVO_API_KEY;
    try {
      await sendOrderEmail(sampleOrder, sampleItems);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(reportedErrors).toHaveLength(1);
      expect(reportedErrors[0].message).toContain('BREVO secrets not set');
    } finally {
      mockEnv.BREVO_API_KEY = 'test-key';
    }
  });
});
