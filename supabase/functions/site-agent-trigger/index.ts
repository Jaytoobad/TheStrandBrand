// ============================================================================
// EDGE FUNCTION: site-agent-trigger
// ============================================================================
// Starts the GitHub Actions workflow "Site Reliability Agent" on demand.
//
// GitHub's own scheduler is not reliable for this repository: the workflow's
// `*/5` cron lands every 2-6 hours instead of every 5 minutes. Supabase's
// pg_cron is exact, so it calls this function, which dispatches a
// repository_dispatch event ("agent-run") that the workflow listens for.
//
// Auth: a bearer token compared in constant time against CRON_SECRET, the
// same secret the ai-error-triage function uses. verify_jwt = false in
// config.toml. The GitHub token is read from this function's own secrets
// (GITHUB_DISPATCH_TOKEN) and is never returned to the caller.
// ============================================================================

const CRON_SECRET = Deno.env.get('CRON_SECRET');
const GITHUB_TOKEN = Deno.env.get('GITHUB_DISPATCH_TOKEN');
const GITHUB_REPO = Deno.env.get('GITHUB_DISPATCH_REPO') || 'Jaytoobad/TheStrandBrand';
const GITHUB_EVENT = 'agent-run';

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return json(405, { error: 'Method not allowed' });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return json(401, { error: 'Unauthorized' });
  }
  const providedToken = authHeader.slice(7);
  if (!CRON_SECRET || !constantTimeEqual(providedToken, CRON_SECRET)) {
    return json(401, { error: 'Unauthorized' });
  }

  if (!GITHUB_TOKEN) {
    console.error('site-agent-trigger: GITHUB_DISPATCH_TOKEN is not set');
    return json(503, { error: 'GITHUB_DISPATCH_TOKEN is not configured' });
  }

  const response = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    body: JSON.stringify({ event_type: GITHUB_EVENT }),
  });

  // GitHub answers 204 No Content when the event is accepted.
  if (response.status === 204 || response.ok) {
    console.log(`site-agent-trigger: dispatched ${GITHUB_EVENT} to ${GITHUB_REPO}`);
    return json(200, {
      ok: true,
      dispatched: true,
      repo: GITHUB_REPO,
      event_type: GITHUB_EVENT,
      at: new Date().toISOString(),
    });
  }

  const detail = (await response.text()).slice(0, 300);
  console.error(`site-agent-trigger: GitHub returned ${response.status}: ${detail}`);
  return json(502, { error: 'GitHub dispatch failed', status: response.status, detail });
});
