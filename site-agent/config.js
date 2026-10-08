// site-agent/config.js
// Central configuration for the Site Reliability Agent.
// All secrets come from environment variables; this file only defines defaults and structure.

export const CONFIG = {
  // Kill switch - if false, agent does nothing
  enabled: process.env.SITE_AGENT_ENABLED !== 'false',

  // If false, agent only diagnoses and alerts (never auto-fixes)
  autoFixEnabled: process.env.AUTO_FIX_ENABLED === 'true',

  // If true, agent can auto-fix protected areas (payments, orders, auth, secrets, migrations)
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
  },

  // Git/deploy configuration
  git: {
    repoUrl: process.env.GIT_REPO_URL || 'https://github.com/Jaytoobad/TheStrandBrand.git',
    mainBranch: 'main',
    deployToken: process.env.DEPLOY_TOKEN || '', // Vercel/Netlify deploy hook or similar
    rollbackToken: process.env.ROLLBACK_TOKEN || '',
  },

  // AI configuration (for analysis)
  ai: {
    enabled: process.env.AI_ENABLED !== 'false', // Master switch for AI analysis
    provider: process.env.AI_PROVIDER || 'openai', // 'openai' | 'anthropic' | 'gemini'
    apiKey: process.env.AI_API_KEY || '',
    model: process.env.AI_MODEL || '', // Empty = provider default
    dailyCostCapUsd: parseFloat(process.env.AI_DAILY_COST_CAP_USD || '0'), // 0 = no cost cap (for free tiers)
    dailyCallCap: parseInt(process.env.AI_DAILY_CALL_CAP || '100', 10), // Hard cap on AI calls per day
    maxTokensPerRequest: 4000,
    requestsPerMinute: parseInt(process.env.AI_REQUESTS_PER_MINUTE || '10', 10), // Rate limit
    patchMode: process.env.AI_PATCH_MODE || 'pr_only', // 'pr_only' | 'auto'
    // Provider-specific defaults
    openai: {
      defaultModel: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
    },
    anthropic: {
      defaultModel: 'claude-3-haiku-20240307',
      baseUrl: 'https://api.anthropic.com/v1',
    },
    gemini: {
      defaultModel: 'gemini-2.0-flash-lite', // Free tier eligible model
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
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

  // Site URL for health checks
  siteUrl: process.env.SITE_URL || 'https://thestrandbrand.com',

  // Paths
  paths: {
    incidentsDir: './site-agent/incidents',
    stateFile: './site-agent/state.json',
    analysisCacheDir: './site-agent/analysis-cache',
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