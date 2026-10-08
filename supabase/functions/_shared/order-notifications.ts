import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

type OrderForNotification = {
  id: string;
  order_number: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  total: number;
  delivery_region?: string | null;
  delivery_city?: string | null;
  delivery_area?: string | null;
  delivery_digital_address?: string | null;
};

type OrderItemForNotification = {
  product_name: string;
  variant_summary: string | null;
  quantity: number;
  subtotal: number;
};

function escapeHtml(value) {
  return value
    .replace(/&/g, "\u0026amp;")
    .replace(/</g, "\u0026lt;")
    .replace(/>/g, "\u0026gt;")
    .replace(/"/g, "\u0026quot;")
    .replace(/'/g, "\u0026#39;");
}

// Build a short "Region, City, Area, Digital Address" string from the order's
// delivery fields, so both customer and admin SMS can carry the delivery details.
function deliveryLocation(order) {
  const parts = [order.delivery_region, order.delivery_city, order.delivery_area, order.delivery_digital_address].filter(Boolean);
  return parts.length > 0 ? parts.join(', ') : 'location not specified';
}

// Short delivery line for customer-facing SMS: area + city, falling back to region.
function customerDeliveryLine(order) {
  const parts = [order.delivery_area, order.delivery_city, order.delivery_region].filter(Boolean);
  return parts.join(', ');
}

function trackUrl(order) {
  const siteUrl = Deno.env.get('PUBLIC_SITE_URL') || 'https://thestrandbrand.com';
  return siteUrl.replace(/\/$/, '') + '/track-order?ref=' + order.order_number;
}

// Report an error from an Edge Function to the shop owner's error_reports table
// so missing-secret or SMS-provider failures are visible rather than silently lost.
async function reportNotificationError(message, context = {}) {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    console.error('Cannot report error: SUPABASE_URL or SERVICE_ROLE_KEY not set.');
    return;
  }
  try {
    const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
    const fingerprint = 'notif_' + btoa(message).slice(0, 32);
    await supabase.rpc('record_error_report', {
      p_fingerprint: fingerprint,
      p_message: message.slice(0, 500),
      p_stack: null,
      p_source: 'edge',
      p_url: null,
      p_user_id: null,
      p_context: JSON.stringify(context),
    });
  } catch (e) {
    console.error('Failed to report notification error:', e);
  }
}

function toE164Ghana(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('233')) return '+' + digits;
  if (digits.startsWith('0')) return '+233' + digits.slice(1);
  if (digits.length === 9) return '+233' + digits;
  return null;
}

async function sendOrderEmail(order, items) {
  const apiKey = Deno.env.get('BREVO_API_KEY');
  const from = Deno.env.get('ORDER_NOTIFICATION_FROM_EMAIL');
  if (!apiKey || !from) {
    console.warn('Order email skipped. Configure BREVO_API_KEY and ORDER_NOTIFICATION_FROM_EMAIL.');
    await reportNotificationError('BREVO secrets not set — order confirmation email was skipped.', { order_number: order.order_number });
    return;
  }

  const itemRows = items.map((item) => {
    const variant = item.variant_summary ? ' (' + escapeHtml(item.variant_summary) + ')' : '';
    return '<li>' + escapeHtml(item.product_name) + variant + ' \u00d7 ' + item.quantity + ' <strong>GH\u20b5' + Number(item.subtotal).toFixed(2) + '</strong></li>';
  }).join('');
  const orderNumber = escapeHtml(order.order_number);
  const customerName = escapeHtml(order.customer_name);
  const siteUrl = (Deno.env.get('PUBLIC_SITE_URL') || '').replace(/\/$/, '');
  const trackLink = siteUrl ? '<p><a href="' + escapeHtml(siteUrl) + '/track-order">Track your order</a></p>' : '';
  const html = '<p>Hello ' + customerName + ',</p><p>Your payment is confirmed and we have started preparing your custom made order.</p><p><strong>Order ' + orderNumber + '</strong></p><ul>' + itemRows + '</ul><p>Please allow 7-10 days for your order to be processed and prepared for dispatch. Delivery takes an additional 2\u20133 days.</p><p>Order total: <strong>GH\u20b5' + Number(order.total).toFixed(2) + '</strong></p>' + trackLink + '<p>Thank you for choosing TheStrandBrand.</p>';

  // ORDER_NOTIFICATION_FROM_EMAIL may be "Name <email@domain>" — Brevo needs
  // the sender split into separate name/email fields.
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

async function sendSms(to, message) {
  const apiKey = Deno.env.get('SASUSYNC_API_KEY');
  const sender = Deno.env.get('SASUSYNC_SENDER_ID');
  if (!apiKey || !sender) {
    console.warn('SMS skipped. Configure SASUSYNC_API_KEY and SASUSYNC_SENDER_ID.');
    if (apiKey === undefined || sender === undefined) {
      await reportNotificationError('SASUSYNC secrets not set — SMS notifications are silently skipped. Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SASUSYNC_API_KEY, and SASUSYNC_SENDER_ID as Edge Function secrets.', { recipient: to || null });
    }
    return;
  }
  if (!to) return;

  const response = await fetch('https://sms.sasulabs.me/api/v1/send', {
    method: 'POST',
    headers: {
      'X-API-Key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender,
      message,
      recipients: [to],
    }),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.success) {
    const reason = body?.message || (typeof body?.detail === 'string' ? body.detail : JSON.stringify(body?.detail)) || 'no reason given';
    const err = new Error('SMS provider did not accept the message (HTTP ' + response.status + '): ' + reason);
    await reportNotificationError(err.message, { recipient: to, provider_status: response.status });
    throw err;
  }
}

async function sendOrderSms(order) {
  const to = toE164Ghana(order.customer_phone);
  if (!to) {
    console.warn('Order SMS skipped for ' + order.order_number + ': customer phone is not a valid Ghana number.');
    return;
  }
  const deliveryLine = customerDeliveryLine(order);
  const url = trackUrl(order);
  await sendSms(
    to,
    'Hi ' + order.customer_name.split(' ')[0] + '\n' +
    'Your order with TheStrandBrand is confirmed!\u{1F389}\n\n' +
    'Order #' + order.order_number + '\n' +
    'Total: GH\u20b5' + Number(order.total).toFixed(2) + '\n' +
    'Delivery: ' + deliveryLine + '\n\n' +
    'Please allow 7\u201310 days for processing + 2\u20133 days for delivery.\n\n' +
    'Track your order here: ' + url + '\n\n' +
    'Thank you for shopping with us! \u{1F90E}'
  );
}

async function sendOrderStatusSms(order, status) {
  const to = toE164Ghana(order.customer_phone);
  if (!to) return;

  const delivery = customerDeliveryLine(order);
  const url = trackUrl(order);
  const orderRef = '#' + order.order_number;

  const messages = {
    dispatched: 'TheStrandBrand: Order ' + order.order_number + ' has been dispatched from our workshop. Expected delivery within 2-3 days. Track: ' + url,
    in_transit: 'TheStrandBrand: Your order ' + order.order_number + ' is out for delivery to ' + delivery + '. Expected today. Track: ' + url,
    delivered: 'TheStrandBrand: Your order ' + order.order_number + ' has been delivered. Thank you for choosing us!',
    cancelled: 'TheStrandBrand: Order ' + order.order_number + ' was cancelled. A refund of GH\u20b5' + Number(order.total).toFixed(2) + ' will be processed shortly. Contact us on WhatsApp if you have questions.',
    expired: 'TheStrandBrand: Order ' + order.order_number + ' was released (not paid). Your cart was not charged. Start a new order anytime at thestrandbrand.com.',
    refunded: 'TheStrandBrand: A refund of GH\u20b5' + Number(order.total).toFixed(2) + ' for order ' + order.order_number + ' has been processed. It should appear in your account within 3-5 business days.',
  };

  const message = messages[status];
  if (message) await sendSms(to, message);
}

async function sendAdminOrderSms(order) {
  const adminPhone = Deno.env.get('ADMIN_PHONE_NUMBER');
  if (!adminPhone) {
    await reportNotificationError('ADMIN_PHONE_NUMBER secret not set — admin order notification SMS was skipped.', { order_number: order.order_number });
    return;
  }
  const to = toE164Ghana(adminPhone);
  if (!to) {
    await reportNotificationError('ADMIN_PHONE_NUMBER is not a valid Ghana number — admin order notification SMS was skipped.', { order_number: order.order_number, configured_number: adminPhone });
    return;
  }

  const delivery = deliveryLocation(order);
  await sendSms(
    to,
    'TheStrandBrand: NEW ORDER ' + order.order_number + ' | GH\u20b5' + Number(order.total).toFixed(2) +
    ' | ' + order.customer_name + ' (' + order.customer_phone + ')' +
    ' | Deliver to: ' + delivery +
    ' | Track: ' + trackUrl(order)
  );
}

export async function sendOrderNotifications(order, items) {
  const results = await Promise.allSettled([
    sendOrderEmail(order, items),
    sendOrderSms(order),
    sendAdminOrderSms(order),
  ]);
  results.forEach((result) => {
    if (result.status === 'rejected') {
      console.error('Order notification failed:', result.reason);
      void reportNotificationError(String(result.reason), { order_number: order.order_number });
    }
  });
}

export async function sendOrderStatusNotifications(order, status) {
  const results = await Promise.allSettled([
    sendOrderStatusSms(order, status),
  ]);
  results.forEach((result) => {
    if (result.status === 'rejected') {
      console.error('Order status notification failed:', result.reason);
      void reportNotificationError(String(result.reason), { order_number: order.order_number, status });
    }
  });
}
