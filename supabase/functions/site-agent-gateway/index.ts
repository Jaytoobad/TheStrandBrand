// ============================================================================
// EDGE FUNCTION: site-agent-gateway
// ============================================================================
// Narrow gateway for the Site Reliability Agent. Replaces direct use of the
// Supabase service-role key in GitHub Actions. All calls are authenticated
// with a bearer token (SITE_AGENT_GATEWAY_TOKEN) compared in constant time.
// verify_jwt = false in config.toml. No CORS headers (server-to-server only).
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

const GATEWAY_TOKEN = Deno.env.get('SITE_AGENT_GATEWAY_TOKEN');
const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

const KEY_PATTERN = /^[a-zA-Z0-9_:-]{1,64}$/;

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

function unauthorized() {
  return new Response(JSON.stringify({ error: 'Unauthorized' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json' },
  });
}

function badRequest(message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status: 400,
    headers: { 'Content-Type': 'application/json' },
  });
}

function conflict(message: string) {
  return new Response(JSON.stringify({ error: message }), {
    status: 409,
    headers: { 'Content-Type': 'application/json' },
  });
}

function validateKey(key: string): boolean {
  return typeof key === 'string' && KEY_PATTERN.test(key);
}

function validateDaysLimit(days: unknown, limit: unknown): { days: number; limit: number } | null {
  const d = Number(days);
  const l = Number(limit);
  if (!Number.isInteger(d) || d < 1 || d > 30) return null;
  if (!Number.isInteger(l) || l < 1 || l > 500) return null;
  return { days: d, limit: l };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return unauthorized();
  }
  const providedToken = authHeader.slice(7);
  if (!GATEWAY_TOKEN || !constantTimeEqual(providedToken, GATEWAY_TOKEN)) {
    return unauthorized();
  }

  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error('site-agent-gateway: missing Supabase env');
    return new Response(JSON.stringify({ error: 'Internal configuration error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return badRequest('Invalid JSON');
  }

  const action = body.action;
  if (typeof action !== 'string') {
    return badRequest('Missing action');
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  try {
    switch (action) {
      case 'kv_get': {
        const key = body.key;
        if (!validateKey(key)) return badRequest('Invalid key');
        const { data, error } = await supabase
          .from('site_agent_kv')
          .select('value, version')
          .eq('key', key)
          .maybeSingle();
        if (error) throw error;
        if (!data) return new Response(JSON.stringify({ value: null, version: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        return new Response(JSON.stringify({ value: data.value, version: data.version }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      case 'kv_upsert': {
        const key = body.key;
        const value = body.value;
        const expectedVersion = body.expectedVersion;
        if (!validateKey(key)) return badRequest('Invalid key');
        // value jsonb (NOT NULL) accepts any non-null JSON: objects, arrays,
        // strings, numbers, booleans. Only undefined/null are rejected so the
        // NOT NULL column constraint is never violated. A scalar such as the
        // agent's lastCleanup timestamp is therefore a valid payload.
        if (value === undefined || value === null) return badRequest('Invalid value');
        if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 0) return badRequest('Invalid expectedVersion');
        const { data, error } = await supabase.rpc('site_agent_upsert_kv', {
          p_key: key,
          p_value: value,
          p_expected_version: expectedVersion,
        });
        if (error) {
          if (error.message.includes('agent_state_conflict')) {
            return conflict('agent_state_conflict');
          }
          throw error;
        }
        return new Response(JSON.stringify({ version: data }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      case 'incident_get': {
        const id = body.id;
        if (typeof id !== 'string' || !id) return badRequest('Invalid id');
        const { data, error } = await supabase
          .from('site_agent_incidents')
          .select('data, version')
          .eq('id', id)
          .maybeSingle();
        if (error) throw error;
        if (!data) return new Response(JSON.stringify({ data: null, version: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        return new Response(JSON.stringify({ data: data.data, version: data.version }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      case 'incident_list': {
        const status = body.status;
        if (status !== undefined && (typeof status !== 'string' || !status)) return badRequest('Invalid status');
        let query = supabase.from('site_agent_incidents').select('id, data, version, created_at, updated_at').order('created_at', { ascending: false });
        if (status) query = query.eq('data->>status', status);
        const { data, error } = await query;
        if (error) throw error;
        return new Response(JSON.stringify({ incidents: data || [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      case 'incident_create': {
        const data = body.data;
        if (!data || typeof data !== 'object') return badRequest('Invalid data');
        if (typeof data.id !== 'string' || !data.id) return badRequest('Missing id');
        if (!validateKey(data.id)) return badRequest('Invalid id');
        const { error } = await supabase
          .from('site_agent_incidents')
          .insert({ id: data.id, data, version: 1 });
        if (error) {
          if (error.code === '23505') return conflict('agent_state_conflict');
          throw error;
        }
        return new Response(JSON.stringify({ version: 1 }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      case 'incident_update': {
        const id = body.id;
        const data = body.data;
        const expectedVersion = body.expectedVersion;
        if (typeof id !== 'string' || !id) return badRequest('Invalid id');
        if (!validateKey(id)) return badRequest('Invalid id');
        if (!data || typeof data !== 'object') return badRequest('Invalid data');
        if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 1) return badRequest('Invalid expectedVersion');
        const { data: version, error } = await supabase.rpc('site_agent_update_incident', {
          p_id: id,
          p_data: data,
          p_expected_version: expectedVersion,
        });
        if (error) {
          if (error.message.includes('agent_state_conflict')) {
            return conflict('agent_state_conflict');
          }
          throw error;
        }
        return new Response(JSON.stringify({ version }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      case 'recent_customer_phones': {
        const validated = validateDaysLimit(body.days, body.limit);
        if (!validated) return badRequest('Invalid days or limit (days 1-30, limit 1-500)');
        const { days, limit } = validated;
        const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
        const { data, error } = await supabase
          .from('orders')
          .select('customer_phone')
          .eq('status', 'paid')
          .gte('created_at', cutoff)
          .limit(limit);
        if (error) throw error;
        const seen = new Set<string>();
        const phones: string[] = [];
        for (const row of data || []) {
          const phone = String(row.customer_phone || '').trim();
          if (phone && !seen.has(phone)) {
            seen.add(phone);
            phones.push(phone);
          }
        }
        return new Response(JSON.stringify({ phones }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }

      default:
        return badRequest('Unknown action');
    }
  } catch (err) {
    console.error(`site-agent-gateway: ${action} failed`, { name: err?.name, code: err?.code });
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
});