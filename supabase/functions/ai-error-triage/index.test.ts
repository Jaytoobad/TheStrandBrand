// Unit tests for the ai-error-triage auth check (Deno.serve handler
// in index.ts).
//
// Follows the repo's test convention: the check is copied here because
// the real module imports https://esm.sh/... at top level, which vitest
// cannot resolve. Keep the copy in sync with the source. No network, no
// Supabase, no SMS — nothing outside the auth check is exercised.
//
// The check must FAIL CLOSED: when CRON_SECRET is unset the handler
// returns 401 for every caller (previously the check was skipped when
// the secret was unset). The cron job is unscheduled and the function
// stays undeployed until pg_net is enabled and a NEW CRON_SECRET is
// set (see docs/PROGRESS.md, Phase 8).

import { describe, it, expect } from 'vitest';

const mockEnv: Record<string, string> = {};

function getEnv(key: string): string | undefined {
  return mockEnv[key];
}

// --- copy of the auth check from ai-error-triage/index.ts ---
// Returns the HTTP status the handler would return: 401 when the
// request is rejected, 200 when authorized (the handler then
// continues to the triage logic).
function authStatus(authHeader: string | null, cronSecret: string | undefined): number {
  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return 401;
  }
  return 200;
}

describe('ai-error-triage auth check (fail closed)', () => {
  it('returns 401 when CRON_SECRET is unset and no token is sent', () => {
    delete mockEnv.CRON_SECRET;
    expect(authStatus(null, getEnv('CRON_SECRET'))).toBe(401);
  });

  it('returns 401 when CRON_SECRET is unset even with a Bearer token', () => {
    delete mockEnv.CRON_SECRET;
    expect(authStatus('Bearer some-token', getEnv('CRON_SECRET'))).toBe(401);
  });

  it('returns 401 when CRON_SECRET is set but the token is wrong', () => {
    mockEnv.CRON_SECRET = 'test-cron-secret';
    expect(authStatus('Bearer wrong-token', getEnv('CRON_SECRET'))).toBe(401);
  });

  it('returns 401 when CRON_SECRET is set but no Authorization header is sent', () => {
    mockEnv.CRON_SECRET = 'test-cron-secret';
    expect(authStatus(null, getEnv('CRON_SECRET'))).toBe(401);
  });

  it('authorizes the matching Bearer token when CRON_SECRET is set', () => {
    mockEnv.CRON_SECRET = 'test-cron-secret';
    expect(authStatus('Bearer test-cron-secret', getEnv('CRON_SECRET'))).toBe(200);
  });

  it('treats an empty CRON_SECRET as unset (still 401)', () => {
    mockEnv.CRON_SECRET = '';
    expect(authStatus('Bearer ', getEnv('CRON_SECRET'))).toBe(401);
  });
});
