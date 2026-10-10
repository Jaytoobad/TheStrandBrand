// site-agent/config.js
// Central configuration for the Site Reliability Agent.
// All secrets come from environment variables; this file only defines defaults and structure.

export const CONFIG = {
  // Kill switch - if false, agent does nothing (default: false for safety)
  enabled: process.env.SITE_AGENT_ENABLED === 'true',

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

  // SMS configuration
  sms: {
    provider: 'sasusync', // 'sasusync' | 'dry-run'
    apiKey: process.env.SASUSYNC_API_KEY || '',
    senderId: process.env.SASUSYNC_SENDER_ID || 'StrandBrand',
    baseUrl: 'https://sms.sasusync.com/api/v1',
    adminPhone: process.env.ADMIN_PHONE || '',
    alternateAdminPhone: process.env.ALTERNATE_ADMIN_PHONE || '',
    customerSmsDelayMinutes: parseInt(process.env.CUSTOMER_SMS_DELAY_MINUTES || '5', 10),
    maxRecipientsPerIncident: parseInt(process.env.MAX_SMS_RECIPIENTS_PER_INCIDENT || '100', 10),
    dailySmsCap: parseInt(process.env.DAILY_SMS_CAP || '500', 10),
    customerOrderWindowDays: parseInt(process.env.CUSTOMER_ORDER_WINDOW_DAYS || '30', 10),
    lowBalanceThreshold: parseInt(process.env.SMS_LOW_BALANCE_THRESHOLD || '50', 10),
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

  // Vercel configuration for rollback
  vercel: {
    token: process.env.VERCEL_TOKEN || '',
    projectId: process.env.VERCEL_PROJECT_ID || '',
    orgId: process.env.VERCEL_ORG_ID || '',
  },

  // AI configuration (for analysis)
  ai: {
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || 'gpt-4o-mini',
    dailyCostCapUsd: parseFloat(process.env.AI_DAILY_COST_CAP_USD || '10'),
    maxTokensPerRequest: 4000,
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

  // Site URL for health checks
  siteUrl: process.env.SITE_URL || 'https://thestrandbrand.com',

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