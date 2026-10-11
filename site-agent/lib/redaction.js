// site-agent/lib/redaction.js
// PII and secret redaction. Applied to EVERYTHING that goes to the
// AI provider, so customer names, emails, phone numbers and API keys
// never leave this machine. Rule-based analysis is unaffected; only
// the prompt sent to the AI is redacted.

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

// Ghana numbers: +233XXXXXXXXX, 233XXXXXXXXX, 0XXXXXXXXX
const GHANA_PHONE_RE = /(?:\+233|233|0)\d{8,9}\b/g;

// Other international numbers: +<digits, spaces, dashes> (7-15 digits)
const INTERNATIONAL_PHONE_RE = /\+\d[\d\s().-]{6,14}\d/g;

// Provider/tool tokens that must never leave the machine.
const SECRET_RE = /\b(?:sk-[A-Za-z0-9_-]{8,}|xkeysib-[A-Za-z0-9_-]{8,}|ss_[A-Za-z0-9_-]{8,}|vercel_[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{8,}|pk_live_[A-Za-z0-9_-]{8,}|pk_test_[A-Za-z0-9_-]{8,})\b/g;

// Object keys whose string values are person names. Deliberately does
// NOT match a bare "name" key: health-check results use `name` for
// page names ("home", "checkout"), which are not PII.
const NAME_KEY_RE = /(customer_name|full_name|first_name|last_name|recipient_name|person_name|deliver_to)/i;

// Capitalised word pairs that are NOT person names: operational
// vocabulary that legitimately appears capitalised in incident
// text. Any other "Word Word" pair is treated as a person name.
const NON_NAME_WORDS = new Set([
  'Site', 'Reliability', 'Agent', 'Engine', 'Health', 'Check', 'Checks',
  'Root', 'Cause', 'Error', 'Errors', 'Report', 'Deployment', 'Deployments',
  'Regression', 'External', 'Service', 'Services', 'Gateway', 'Payment',
  'Payments', 'Code', 'Bug', 'Config', 'Configuration', 'Internal', 'Server',
  'Database', 'Schema', 'Webhook', 'Customer', 'Customers', 'Order', 'Orders',
  'Product', 'Products', 'Cart', 'Checkout', 'Home', 'Shop', 'Track',
  'HTTP', 'API', 'URL', 'ID', 'SMS', 'Email', 'Phone', 'Number', 'AI',
  'Gemini', 'Google', 'OpenAI', 'Anthropic', 'Vercel', 'Supabase',
  'Paystack', 'Brevo', 'SasuSync', 'GitHub', 'Node', 'Edge', 'Function',
  'Functions', 'Admin', 'Staff', 'Guest', 'User', 'Users', 'Account',
  'Accounts', 'New', 'Recent', 'Previous', 'Next', 'Last', 'First',
  'Current', 'Daily', 'Main', 'Branch', 'Pull', 'Request', 'Merge',
  'Deploy', 'Rollback', 'Rolled', 'Back', 'Fixed', 'Failed', 'Failure',
  'Failures', 'Timeout', 'Abort', 'Aborted', 'True', 'False', 'Null',
  'The', 'Strand', 'Brand', 'Incident', 'Incidents', 'Status', 'State',
  'Attempt', 'Attempts', 'Max', 'Min', 'Total', 'Count', 'Counts',
]);

const NAME_BIGRAM_RE = /\b([A-Z][a-z]{2,}) ([A-Z][a-z]{2,})\b/g;

// Redact "Firstname Lastname" pairs in free text. Single-word
// names cannot be detected reliably and are left as-is; use
// structured name fields (redacted via NAME_KEY_RE) when known.
function redactNames(text) {
  return text.replace(NAME_BIGRAM_RE, (match, first, second) => {
    if (NON_NAME_WORDS.has(first) || NON_NAME_WORDS.has(second)) {
      return match;
    }
    return '[redacted-name]';
  });
}

export function redactText(input) {
  if (typeof input !== 'string') return input;
  return redactNames(
    input
      .replace(SECRET_RE, '[redacted-key]')
      .replace(EMAIL_RE, '[redacted-email]')
      .replace(INTERNATIONAL_PHONE_RE, '[redacted-phone]')
      .replace(GHANA_PHONE_RE, '[redacted-phone]'),
  );
}

// Deep-walk any JSON-like value, redacting strings in place.
// Values under person-name keys are redacted wholesale.
export function redactObject(value, key = '') {
  if (typeof value === 'string') {
    const redacted = redactText(value);
    if (NAME_KEY_RE.test(key)) return '[redacted-name]';
    return redacted;
  }
  if (Array.isArray(value)) {
    return value.map(v => redactObject(v, key));
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = redactObject(v, k);
    }
    return out;
  }
  return value;
}

export { NAME_KEY_RE, EMAIL_RE, GHANA_PHONE_RE, INTERNATIONAL_PHONE_RE, SECRET_RE };
export default { redactText, redactObject };
