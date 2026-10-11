import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Analyzer } from '../lib/analyzer.js';
import { StateManager } from '../lib/state.js';
import { redactText, redactObject } from '../lib/redaction.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

const GEMINI_JSON = JSON.stringify({
  candidates: [{
    cause: 'Recent deployment introduced a regression',
    solutions: [{ action: 'rollback', description: 'Rollback to previous deployment', risk: 'low' }],
    confidence: 0.7,
    reasoning: 'deploy',
  }],
  selected: {
    cause: 'Recent deployment introduced a regression',
    solution: { action: 'rollback', description: 'Rollback to previous deployment', risk: 'low' },
    reasoning: 'deploy',
    riskLevel: 'low',
  },
});

function geminiResponse() {
  return {
    ok: true,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: GEMINI_JSON }] }, finishReason: 'STOP' }],
    }),
  };
}

describe('AI redaction', () => {
  it('redacts emails, phones and keys', () => {
    const out = redactText('Contact Ama at ama@example.com or +233541234567, key sk-abcdef1234567890');
    expect(out).not.toContain('ama@example.com');
    expect(out).not.toContain('+233541234567');
    expect(out).not.toContain('sk-abcdef1234567890');
    expect(out).toContain('[redacted-email]');
    expect(out).toContain('[redacted-phone]');
    expect(out).toContain('[redacted-key]');
  });

  it('redacts Ghana phone formats 0XXXXXXXXX and 233XXXXXXXXX', () => {
    expect(redactText('call 0541234567 now')).not.toContain('0541234567');
    expect(redactText('call 233541234567 now')).not.toContain('233541234567');
  });

  it('redacts Brevo, SasuSync, Vercel and Google keys', () => {
    const out = redactText('xkeysib-abcdef1234 ss_abcdef1234 vercel_abcdef1234 AIzaabcdef1234');
    expect(out).not.toContain('xkeysib-');
    expect(out).not.toContain('ss_abcdef');
    expect(out).not.toContain('vercel_abcdef');
    expect(out).not.toContain('AIzaabcdef');
  });

  it('redacts person-name fields but keeps page names', () => {
    const out = redactObject({ customer_name: 'Ama Mensah', name: 'home' });
    expect(out.customer_name).toBe('[redacted-name]');
    expect(out.name).toBe('home');
  });

  it('redacts name pairs in free text but keeps ops vocabulary', () => {
    const out = redactText('Payment failed for Ama Mensah during Site Reliability check');
    expect(out).toContain('Payment failed for [redacted-name]');
    expect(out).toContain('Site Reliability check');
  });
});

describe('Analyzer - Gemini provider', () => {
  let analyzer;
  let stateManager;
  let stateFile;
  let fetchCalls;

  const makeConfig = (aiOverrides = {}) => ({
    ai: {
      enabled: true,
      provider: 'gemini',
      apiKey: 'test-gemini-key',
      model: 'gemini-3.5-flash',
      dailyCostCapUsd: 10,
      dailyCallCap: 50,
      maxTokensPerRequest: 4000,
      requestsPerMinute: 0,
      maxRetries: 3,
      backoffBaseMs: 1,
      gemini: { baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
      ...aiOverrides,
    },
    paths: { stateFile },
  });

  const makeIncident = () => stateManager.createIncident({
    trigger: 'home',
    triggerDetails: { url: 'https://thestrandbrand.com/', status: 500, error: 'HTTP 500' },
    consecutiveFailures: 3,
    severity: 'critical',
  });

  beforeEach(() => {
    fetchCalls = [];
    stateFile = path.join(os.tmpdir(), `test-state-gemini-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    stateManager = new StateManager({ stateFile });
    analyzer = new Analyzer({ config: makeConfig(), stateManager });
    global.fetch = vi.fn().mockImplementation((url, options) => {
      fetchCalls.push({ url, options });
      return Promise.resolve(geminiResponse());
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    delete global.fetch;
    if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
  });

  it('posts to the Gemini generateContent endpoint with x-goog-api-key', async () => {
    const incident = makeIncident();
    const result = await analyzer.analyze(incident);

    expect(result.method).toBe('ai');
    expect(fetchCalls.length).toBe(1);
    expect(fetchCalls[0].url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent',
    );
    expect(fetchCalls[0].options.method).toBe('POST');
    expect(fetchCalls[0].options.headers['x-goog-api-key']).toBe('test-gemini-key');

    const body = JSON.parse(fetchCalls[0].options.body);
    expect(body.contents[0].role).toBe('user');
    expect(typeof body.contents[0].parts[0].text).toBe('string');
    expect(body.system_instruction.parts[0].text).toContain('JSON');
    expect(body.generationConfig.maxOutputTokens).toBe(4000);
    expect(body.generationConfig.temperature).toBe(0.1);
  });

  it('redacts names, emails, phones and keys before they reach the AI', async () => {
    const incident = makeIncident();
    const updated = stateManager.updateIncident(incident.id, {
      triggerDetails: {
        url: 'https://thestrandbrand.com/checkout',
        status: 500,
        error: 'Payment failed for Ama Mensah ama@example.com +233541234567 sk-abcdef1234567890',
      },
      customer_name: 'Ama Mensah',
    });

    await analyzer.analyze(updated);

    const sent = fetchCalls[0].options.body;
    expect(sent).not.toContain('Ama Mensah');
    expect(sent).not.toContain('ama@example.com');
    expect(sent).not.toContain('+233541234567');
    expect(sent).not.toContain('sk-abcdef1234567890');
    expect(sent).toContain('[redacted-email]');
    expect(sent).toContain('[redacted-phone]');
    expect(sent).toContain('[redacted-key]');
  });

  it('backs off and retries on HTTP 429, then succeeds', async () => {
    vi.useFakeTimers();
    const incident = makeIncident();

    let call = 0;
    global.fetch = vi.fn().mockImplementation(() => {
      call += 1;
      if (call === 1) {
        return Promise.resolve({ ok: false, status: 429, text: async () => 'rate limited' });
      }
      return Promise.resolve(geminiResponse());
    });

    const promise = analyzer.analyze(incident);
    await vi.advanceTimersByTimeAsync(10000);
    const result = await promise;

    expect(result.method).toBe('ai');
    expect(call).toBe(2);
  });

  it('falls back to rule-based analysis after repeated 429s', async () => {
    vi.useFakeTimers();
    const incident = makeIncident();

    global.fetch = vi.fn().mockImplementation(() =>
      Promise.resolve({ ok: false, status: 429, text: async () => 'rate limited' }));

    const promise = analyzer.analyze(incident);
    await vi.advanceTimersByTimeAsync(60000);
    const result = await promise;

    expect(result.method).toBe('rule-based');
    expect(global.fetch).toHaveBeenCalledTimes(3); // maxRetries
  });

  it('stays rule-based when AI is disabled, without any fetch', async () => {
    const disabled = new Analyzer({
      config: makeConfig({ enabled: false }),
      stateManager,
    });
    const incident = makeIncident();
    const result = await disabled.analyze(incident);

    expect(result.method).toBe('rule-based');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('stays rule-based when the daily AI call cap is reached', async () => {
    stateManager.state.dailyCounters = {};
    // Fill today's AI call counter up to the cap of 50.
    for (let i = 0; i < 50; i += 1) stateManager.incrementAiCall();

    const incident = makeIncident();
    const result = await analyzer.analyze(incident);

    expect(result.method).toBe('rule-based');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
