// site-agent/config.js
// Central configuration for the Site Reliability Agent.
// All secrets come from environment variables; this file only defines defaults and structure.

export const CONFIG = {
  // Kill switch - if false, agent does nothing (default: false for safety).
  // Trimmed + lowercased so hidden whitespace from the repo variable UI
  // (e.g. ' true\n') still counts; anything else stays off.
  enabled: String(process.env.SITE_AGENT_ENABLED).trim().toLowerCase() === 'true',

  // If false, agent only diagnoses and alerts (never auto-fixes) (default: false)
  autoFixEnabled: process.env.AUTO_FIX_ENABLED === 'true',

  // If true, agent can auto-fix protected areas (payments, orders, auth, secrets, migrations) (default: false)
  autoFixProtectedAreas: process.env.AUTO_FIX_PROTECTED_AREAS === 'true',

  // Health check targets (relative to SITE_URL)
  healthChecks: {
    urls: [
      { path: '/', name: 'home', critical: true },
      { path: '/shop', name: 'shop', critical: true },
      { path: '/product/test', name: 'product', critical: true, expectRedirect: true },
      { path: '/cart', name: 'cart', critical: true },
      { path: '/checkout', name: 'checkout', critical: true },
    ],
    timeoutMs: 10000,
    retries: 2,
    retryDelayMs: 2000,
  },

  // Incident confirmation threshold
  incident: {
    confirmationThreshold: parseInt(process.env.INCIDENT_CONFIRMATION_THRESHOLD || '3', 10),
    maxFixAttempts: parseInt(process.env.MAX_FIX_ATTEMPTS || '3', 10),
  },

  // SMS configuration.
  // The provider is read from SMS_PROVIDER (default 'dry-run'). The real
  // SasuSync adapter is only used when SMS_PROVIDER === 'sasusync' AND
  // SASUSYNC_API_KEY is set. A missing key never crashes the agent: it
  // silently falls back to the dry-run adapter and logs a warning.
  sms: {
    provider: (process.env.SMS_PROVIDER || 'dry-run').trim().toLowerCase(),
    apiKey: process.env.SASUSYNC_API_KEY || '',
    senderId: process.env.SASUSYNC_SENDER_ID || 'StrandBrand',
    baseUrl: 'https://sms.sasusync.com/api/v1',
    adminPhone: process.env.ADMIN_PHONE || '',
    alternateAdminPhone: process.env.ALTERNATE_ADMIN_PHONE || '',
    // Kill switch for customer outage SMS. When false (default), the agent
    // never fetches customer phone numbers and never sends customer SMS.
    // Leave unset/false until the privacy policy covers outage SMS.
    customerSmsEnabled: process.env.CUSTOMER_SMS_ENABLED === 'true',
    customerSmsDelayMinutes: parseInt(process.env.CUSTOMER_SMS_DELAY_MINUTES || '5', 10),
    maxRecipientsPerIncident: parseInt(process.env.MAX_SMS_RECIPIENTS_PER_INCIDENT || '100', 10),
    dailySmsCap: parseInt(process.env.DAILY_SMS_CAP || '500', 10),
    customerOrderWindowDays: parseInt(process.env.CUSTOMER_ORDER_WINDOW_DAYS || '30', 10),
    lowBalanceThreshold: parseInt(process.env.SMS_LOW_BALANCE_THRESHOLD || '50', 10),
    // Phones that must never receive customer SMS (opt-out list).
    optOutPhones: process.env.SMS_OPT_OUT_PHONES
      ? process.env.SMS_OPT_OUT_PHONES.split(',').map(p => p.trim()).filter(Boolean)
      : [],
  },

  // Email configuration (Brevo transactional API)
  email: {
    provider: 'brevo',
    apiKey: process.env.BREVO_AGENT_API_KEY || '',
    fromEmail: process.env.EMAIL_FROM || '',
    fromName: process.env.EMAIL_FROM_NAME || 'StrandBrand Alerts',
    adminEmails: process.env.ADMIN_EMAILS ? process.env.ADMIN_EMAILS.split(',').map(e => e.trim()).filter(Boolean) : [],
    dryRun: process.env.EMAIL_DRY_RUN === 'true',
  },

  // Vercel configuration (for rollback and deployment)
  vercel: {
    token: process.env.VERCEL_TOKEN || '',
    projectId: process.env.VERCEL_PROJECT_ID || '',
    orgId: process.env.VERCEL_ORG_ID || '',
    rollbackWindowMinutes: parseInt(process.env.VERCEL_ROLLBACK_WINDOW_MINUTES || '60', 10),
  },

  // Git/deploy configuration
  git: {
    repoUrl: process.env.GIT_REPO_URL || 'https://github.com/Jaytoobad/TheStrandBrand.git',
    mainBranch: 'main',
    deployToken: process.env.DEPLOY_TOKEN || '',
    rollbackToken: process.env.ROLLBACK_TOKEN || '',
  },

  // AI configuration (root cause analysis). OFF by default:
  // AI_ENABLED must be 'true' AND an API key must be present.
  ai: {
    enabled: process.env.AI_ENABLED === 'true',
    provider: process.env.AI_PROVIDER || 'gemini',
    // Gemini API key (Google AI Studio). AI_API_KEY kept as fallback.
    apiKey: process.env.GEMINI_API_KEY || process.env.AI_API_KEY || '',
    // Free-tier model name, from env. Default is the Gemini free-tier
    // model from Google's current docs (gemini-3.5-flash).
    model: process.env.GEMINI_MODEL || process.env.AI_MODEL || 'gemini-3.5-flash',
    // AI code fixes: 'pr_only' = fix/incident-<id> branch + PR only.
    // Never auto-merge, never auto-deploy AI code.
    patchMode: process.env.AI_PATCH_MODE || 'pr_only',
    // Hard daily cap on AI calls (independent of cost).
    dailyCallCap: parseInt(process.env.AI_DAILY_CALL_CAP || '50', 10),
    dailyCostCapUsd: parseFloat(process.env.AI_DAILY_COST_CAP_USD || '10'),
    maxTokensPerRequest: 4000,
    requestsPerMinute: parseInt(process.env.AI_REQUESTS_PER_MINUTE || '10', 10),
    maxRetries: parseInt(process.env.AI_MAX_RETRIES || '3', 10),
    backoffBaseMs: parseInt(process.env.AI_BACKOFF_BASE_MS || '1000', 10),
    gemini: {
      // Google Generative Language API (current official docs)
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      defaultModel: 'gemini-3.5-flash',
    },
  },

  // Cost/rate limits
  limits: {
    maxIncidentsPerDay: 50,
    maxFixAttemptsPerIncident: 3,
    maxAnalysisRetries: 2,
  },

  // Supabase (for checking orders, webhooks, etc.)
  supabase: {
    url: process.env.SUPABASE_URL || '',
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY || '',
  },

  // Site Agent Gateway (narrow token, replaces service-role key in CI)
  gateway: {
    url: process.env.SITE_AGENT_GATEWAY_URL || '',
    token: process.env.SITE_AGENT_GATEWAY_TOKEN || '',
  },

  // Site URL for health checks. NO default: if SITE_URL is unset the agent
  // logs a clear error and exits before running any health check or alert.
  siteUrl: process.env.SITE_URL || '',

  // Paths
  paths: {
    incidentsDir: './site-agent/incidents',
    stateFile: './site-agent/state.json',
  },
};

// Protected area keywords - incidents touching these require approval unless autoFixProtectedAreas=true
export const PROTECTED_AREAS = [
  'payment',
  'order',
  'checkout',
  'cart',
  'auth',
  'authentication',
  'secret',
  'migration',
  'database',
  'schema',
  'supabase',
  'stripe',
  'paystack',
  'webhook',
  'customer_data',
  'pii',
];

export function isProtectedArea(text) {
  const lower = text.toLowerCase();
  return PROTECTED_AREAS.some(area => lower.includes(area));
}

export default CONFIG;