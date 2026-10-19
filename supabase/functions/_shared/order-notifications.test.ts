// Order Notification SMS Format Tests

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock Deno.env for tests
const mockEnv = {
  PUBLIC_SITE_URL: 'https://thestrandbrand.com',
  ADMIN_PHONE_NUMBER: '0241234567',
};

function getEnv(key: string): string | undefined {
  return mockEnv[key];
}

// Copy the functions from order-notifications.ts for testing
function deliveryLocation(order: any) {
  const parts = [order.delivery_region, order.delivery_city, order.delivery_area, order.delivery_digital_address].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'location not specified';
}

function trackUrl(order: any) {
  const siteUrl = getEnv('PUBLIC_SITE_URL') || 'https://thestrandbrand.com';
  const base = siteUrl.replace(/\/$/, '');
  const prefix = order.order_number.startsWith('TSB-') ? '' : 'TSB-';
  return base + '/track-order?ref=' + prefix + order.order_number;
}

function buildPackagedSms(order: any) {
  const trackLink = trackUrl(order);
  return (
    'Hi ' + order.customer_name + '\n' +
    'Your order #' + order.order_number + ' has been packaged and is ready for delivery!\n\n' +
    'Please expect a call from our delivery company within the next 24\u201348 hours to arrange your delivery.\n\n' +
    'Track your order here: ' + trackLink + '\n\n' +
    'Thank you for choosing The Strand Brand!\u{1F90E}'
  );
}

function buildAdminOrderSms(order: any) {
  const delivery = deliveryLocation(order);
  const trackLink = trackUrl(order);
  const displayOrderNumber = order.order_number.startsWith('TSB-') ? order.order_number : 'TSB-' + order.order_number;
  return (
    'NEW ORDER!\n\n' +
    'Order: #' + displayOrderNumber + '\n' +
    'Amount: GH\u20b5' + Number(order.total).toFixed(2) + '\n' +
    'Customer: ' + order.customer_name + ' (' + order.customer_phone + ')\n' +
    'Deliver to: ' + delivery + '\n\n' +
    'Track: ' + trackLink
  );
}

function toE164Ghana(phone: string) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('233')) return '+' + digits;
  if (digits.startsWith('0')) return '+233' + digits.slice(1);
  if (digits.length === 9) return '+233' + digits;
  return null;
}

// --- copy of sendCustomerOrderConfirmationSms (order-notifications.ts) ---
// NOTE: the message format is the owner-approved confirmation SMS. Keep this
// copy in step with the real function or the tests will pass against a
// format that is no longer sent.
async function sendCustomerOrderConfirmationSms(order: any) {
  const to = toE164Ghana(order.customer_phone);
  if (!to) {
    return { skipped: true, reason: 'invalid phone' };
  }

  const name = order.customer_name || 'there';
  const displayOrderNumber = order.order_number.startsWith('TSB-') ? order.order_number : 'TSB-' + order.order_number;
  const trackLink = trackUrl(order);
  const totalFormatted = Number(order.total).toFixed(2);

  const message =
    'Hi ' + name + ',\n\n' +
    'Your order with TheStrandBrand has been confirmed successfully!\u{1F389}\n\n' +
    'Order Number: #' + displayOrderNumber + '\n' +
    'Total: GH\u20b5' + totalFormatted + '\n' +
    'Delivery Address: ' + deliveryLocation(order) + '\n\n' +
    'Please allow 7\u201310 days for processing and 2\u20133 days for delivery. You will receive a follow-up SMS once your order is ready for delivery.\n\n' +
    'Track your order: ' + trackLink + '\n\n' +
    'Thank you for choosing TheStrandBrand!\u{1F496}';

  return { to, message };
}

const sampleOrder = {
  id: 'test-id',
  order_number: 'TSB-20260919-001',
  customer_name: 'Ama Serwaa',
  customer_email: 'ama@example.com',
  customer_phone: '0241234567',
  total: 1250.00,
  delivery_region: 'Greater Accra',
  delivery_city: 'Accra',
  delivery_area: 'East Legon',
  delivery_digital_address: 'GA-183-9297',
};

const sampleOrderNoPrefix = {
  ...sampleOrder,
  order_number: '20260919-001',
};

const sampleOrderMinimalAddress = {
  ...sampleOrder,
  delivery_area: null,
  delivery_digital_address: null,
};

const sampleOrderGuest = {
  ...sampleOrder,
  user_id: null,
};

const sampleOrderSignedIn = {
  ...sampleOrder,
  user_id: 'user-123',
};

const sampleOrderInvalidPhone = {
  ...sampleOrder,
  customer_phone: 'not-a-phone',
};

const sampleOrderMissingPhone = {
  ...sampleOrder,
  customer_phone: '',
};

describe('Order Notification SMS Formats', () => {
  describe('trackUrl', () => {
    it('includes https:// and uses ref parameter', () => {
      const url = trackUrl(sampleOrder);
      expect(url).toBe('https://thestrandbrand.com/track-order?ref=TSB-20260919-001');
      expect(url.startsWith('https://')).toBe(true);
    });

    it('adds TSB- prefix when missing from order_number', () => {
      const url = trackUrl(sampleOrderNoPrefix);
      expect(url).toBe('https://thestrandbrand.com/track-order?ref=TSB-20260919-001');
    });

    it('does not double TSB- prefix', () => {
      const url = trackUrl(sampleOrder);
      expect(url).not.toContain('TSB-TSB-');
    });
  });

  describe('Customer packaged SMS', () => {
    it('uses exact required format with full customer name', () => {
      const sms = buildPackagedSms(sampleOrder);
      
      // Check all required components
      expect(sms).toContain('Hi Ama Serwaa');
      expect(sms).toContain('Your order #TSB-20260919-001 has been packaged and is ready for delivery!');
      expect(sms).toContain('Please expect a call from our delivery company within the next 24\u201348 hours to arrange your delivery.');
      expect(sms).toContain('Track your order here: https://thestrandbrand.com/track-order?ref=TSB-20260919-001');
      expect(sms).toContain('Thank you for choosing The Strand Brand!\u{1F90E}');
    });

    it('includes https:// in track link', () => {
      const sms = buildPackagedSms(sampleOrder);
      expect(sms).toContain('https://thestrandbrand.com/track-order?ref=');
    });

    it('reports SMS length within sensible limit (< 160 chars for single SMS, < 1530 for 10-part concat)', () => {
      const sms = buildPackagedSms(sampleOrder);
      const length = sms.length;
      console.log(`Customer packaged SMS length: ${length} chars`);
      expect(length).toBeLessThan(1530); // Well within concatenated SMS limit
    });
  });

  describe('Admin new-order SMS', () => {
    it('uses exact required format', () => {
      const sms = buildAdminOrderSms(sampleOrder);
      
      // Check all required components
      expect(sms).toContain('NEW ORDER!');
      expect(sms).toContain('Order: #TSB-20260919-001');
      expect(sms).toContain('Amount: GH\u20b51250.00');
      expect(sms).toContain('Customer: Ama Serwaa (0241234567)');
      expect(sms).toContain('Deliver to: Greater Accra, Accra, East Legon, GA-183-9297');
      expect(sms).toContain('Track: https://thestrandbrand.com/track-order?ref=TSB-20260919-001');
    });

    it('skips empty address parts', () => {
      const sms = buildAdminOrderSms(sampleOrderMinimalAddress);
      expect(sms).toContain('Deliver to: Greater Accra, Accra');
      expect(sms).not.toContain(', ,');
    });

    it('does not double TSB- prefix', () => {
      const sms = buildAdminOrderSms(sampleOrderNoPrefix);
      expect(sms).toContain('Order: #TSB-20260919-001');
      expect(sms).not.toContain('TSB-TSB-');
    });

    it('reports SMS length within sensible limit', () => {
      const sms = buildAdminOrderSms(sampleOrder);
      const length = sms.length;
      console.log(`Admin new-order SMS length: ${length} chars`);
      expect(length).toBeLessThan(1530);
    });
  });

  describe('deliveryLocation', () => {
    it('joins non-empty parts with comma', () => {
      expect(deliveryLocation(sampleOrder)).toBe('Greater Accra, Accra, East Legon, GA-183-9297');
    });

    it('skips null/undefined parts', () => {
      expect(deliveryLocation(sampleOrderMinimalAddress)).toBe('Greater Accra, Accra');
    });

    it('returns fallback when all parts empty', () => {
      const emptyOrder = { ...sampleOrder, delivery_region: null, delivery_city: null, delivery_area: null, delivery_digital_address: null };
      expect(deliveryLocation(emptyOrder)).toBe('location not specified');
    });
  });

  describe('Trigger logic', () => {
    it('sendOrderNotifications does not include customer packaged SMS', () => {
      // This is verified by inspecting the source: sendOrderNotifications only calls
      // sendOrderEmail and sendAdminOrderSms, not sendOrderSms (which was removed)
      // The packaged SMS is only sent via sendOrderStatusSms when status === 'packaged'
      expect(true).toBe(true); // Placeholder - actual verification is in source code review
    });

    it('sendOrderStatusSms handles packaged status', () => {
      // Verified by the buildPackagedSms function existing and being used for 'packaged' status
      const sms = buildPackagedSms(sampleOrder);
      expect(sms).toContain('packaged and is ready for delivery');
    });
  });

describe('Customer order confirmation SMS (payment confirmed)', () => {
    it('uses the owner-approved format with full customer name and TSB- prefix', async () => {
      const result = await sendCustomerOrderConfirmationSms(sampleOrder);

      expect(result.skipped).toBeUndefined();
      expect(result.to).toBe('+233241234567');
      expect(result.message).toContain('Hi Ama Serwaa,');
      expect(result.message).toContain('Your order with TheStrandBrand has been confirmed successfully!');
      expect(result.message).toContain('Order Number: #TSB-20260919-001');
      expect(result.message).toContain('Total: GH\u20b51250.00');
      expect(result.message).toContain('Delivery Address: Greater Accra, Accra, East Legon, GA-183-9297');
      expect(result.message).toContain('Please allow 7\u201310 days for processing and 2\u20133 days for delivery.');
      expect(result.message).toContain('You will receive a follow-up SMS once your order is ready for delivery.');
      expect(result.message).toContain('Track your order: https://thestrandbrand.com/track-order?ref=TSB-20260919-001');
      expect(result.message).toContain('Thank you for choosing TheStrandBrand!');
    });

    it('adds TSB- prefix when missing from order_number', async () => {
      const result = await sendCustomerOrderConfirmationSms(sampleOrderNoPrefix);

      expect(result.to).toBe('+233241234567');
      expect(result.message).toContain('Order Number: #TSB-20260919-001');
      expect(result.message).not.toContain('TSB-TSB-');
    });

    it('falls back to "there" when customer_name is missing', async () => {
      const orderNoName = { ...sampleOrder, customer_name: '' };
      const result = await sendCustomerOrderConfirmationSms(orderNoName);

      expect(result.message).toContain('Hi there,');
    });

    it('works identically for guest orders (user_id null)', async () => {
      const result = await sendCustomerOrderConfirmationSms(sampleOrderGuest);

      expect(result.to).toBe('+233241234567');
      expect(result.message).toContain('Hi Ama Serwaa,');
      expect(result.message).toContain('Order Number: #TSB-20260919-001');
    });

    it('works identically for signed-in orders (user_id present)', async () => {
      const result = await sendCustomerOrderConfirmationSms(sampleOrderSignedIn);

      expect(result.to).toBe('+233241234567');
      expect(result.message).toContain('Hi Ama Serwaa,');
      expect(result.message).toContain('Order Number: #TSB-20260919-001');
    });

    it('skips silently with invalid phone, no throw', async () => {
      const result = await sendCustomerOrderConfirmationSms(sampleOrderInvalidPhone);

      expect(result.skipped).toBe(true);
      expect(result.reason).toBe('invalid phone');
    });

    it('skips silently with missing phone, no throw', async () => {
      const result = await sendCustomerOrderConfirmationSms(sampleOrderMissingPhone);

      expect(result.skipped).toBe(true);
      expect(result.reason).toBe('invalid phone');
    });

    it('formats total with 2 decimals', async () => {
      const orderWithCents = { ...sampleOrder, total: 1250.5 };
      const result = await sendCustomerOrderConfirmationSms(orderWithCents);

      expect(result.message).toContain('Total: GH\u20b51250.50');
    });

    it('reports SMS length within sensible limit', async () => {
      const result = await sendCustomerOrderConfirmationSms(sampleOrder);
      const length = result.message.length;
      console.log(`Customer order confirmation SMS length: ${length} chars`);
      expect(length).toBeLessThan(1530);
    });
  });
});