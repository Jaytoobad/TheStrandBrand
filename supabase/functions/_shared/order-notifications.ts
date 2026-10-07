type OrderForNotification = {
  id: string;
  order_number: string;
  customer_name: string;
  customer_email: string;
  customer_phone: string;
  total: number;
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

function toE164Ghana(phone) {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('233')) return '+' + digits;
  if (digits.startsWith('0')) return '+233' + digits.slice(1);
  if (digits.length === 9) return '+233' + digits;
  return null;
}

async function sendOrderEmail(order, items) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('ORDER_NOTIFICATION_FROM_EMAIL');
  if (!apiKey || !from) {
    console.warn('Order email skipped. Configure RESEND_API_KEY and ORDER_NOTIFICATION_FROM_EMAIL.');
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

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'Content-Type': 'application/json',
      'Idempotency-Key': 'order-confirmation-' + order.id,
    },
    body: JSON.stringify({
      from,
      to: [order.customer_email],
      subject: 'Order ' + order.order_number + ' confirmed',
      html,
    }),
  });
  if (!response.ok) throw new Error('Order email provider returned ' + response.status + '.');
}

async function sendSms(to, message) {
  const apiKey = Deno.env.get('SASUSYNC_API_KEY');
  const sender = Deno.env.get('SASUSYNC_SENDER_ID');
  if (!apiKey || !sender) {
    console.warn('SMS skipped. Configure SASUSYNC_API_KEY and SASUSYNC_SENDER_ID.');
    return;
  }
  if (!to) return;

  const response = await fetch('https://sms.sasusync.com/api/send', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender_id: sender,
      message,
      recipients: [to],
    }),
  });

  const body = await response.json().catch(() => null);
  if (!response.ok || body?.status !== 'success') {
    const reason = body?.message || body?.data?.message || 'no reason given';
    throw new Error('SMS provider did not accept the message (HTTP ' + response.status + '): ' + reason);
  }
}

async function sendOrderSms(order) {
  const to = toE164Ghana(order.customer_phone);
  if (!to) {
    console.warn('Order SMS skipped for ' + order.order_number + ': customer phone is not a valid Ghana number.');
    return;
  }
  await sendSms(to, 'TheStrandBrand: Order ' + order.order_number + ' is confirmed. Please allow 7-10 days for processing and dispatch preparation. Delivery takes an additional 2-3 days.');
}

async function sendOrderStatusSms(order, status) {
  const to = toE164Ghana(order.customer_phone);
  if (!to) return;

  const messages = {
    in_transit: 'TheStrandBrand: Your order ' + order.order_number + ' is out for delivery. Expected within 2-3 days. Track: ' + Deno.env.get('PUBLIC_SITE_URL') + '/track-order',
    delivered: 'TheStrandBrand: Your order ' + order.order_number + ' has been delivered. Thank you for choosing us!',
  };

  const message = messages[status];
  if (message) await sendSms(to, message);
}

async function sendAdminOrderSms(order) {
  const adminPhone = Deno.env.get('ADMIN_PHONE_NUMBER');
  if (!adminPhone) return;
  const to = toE164Ghana(adminPhone);
  if (!to) return;

  await sendSms(to, 'TheStrandBrand: New order ' + order.order_number + ' placed for GH\u20b5' + Number(order.total).toFixed(2) + '. Customer: ' + order.customer_name + ' (' + order.customer_phone + ').');
}

export async function sendOrderNotifications(order, items) {
  const results = await Promise.allSettled([
    sendOrderEmail(order, items),
    sendOrderSms(order),
    sendAdminOrderSms(order),
  ]);
  results.forEach((result) => {
    if (result.status === 'rejected') console.error('Order notification failed:', result.reason);
  });
}

export async function sendOrderStatusNotifications(order, status) {
  const results = await Promise.allSettled([
    sendOrderStatusSms(order, status),
  ]);
  results.forEach((result) => {
    if (result.status === 'rejected') console.error('Order status notification failed:', result.reason);
  });
}
