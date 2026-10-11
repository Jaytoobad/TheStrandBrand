// site-agent/lib/analyzer.js
// AI-powered root cause analysis and fix planning.

import { redactObject } from './redaction.js';

export class Analyzer {
  constructor({ config, stateManager }) {
    this.config = config;
    this.state = stateManager;
    // `enabled` defaults to true (matching config.js, where the only way to
    // disable is an explicit AI_ENABLED=false). A missing key still disables
    // analysis, because there is nothing to call.
    this.aiEnabled = config.ai.enabled !== false && !!config.ai.apiKey;
    this.callTimestamps = [];
  }

  async analyze(incident) {
    // Gather evidence
    const evidence = await this.gatherEvidence(incident);

    // Check if protected area
    const protectedArea = this.isProtectedArea(evidence);
    this.state.updateIncident(incident.id, { protectedArea });

    // If AI is not enabled or has no key, do rule-based analysis
    if (!this.aiEnabled) {
      return this.ruleBasedAnalysis(incident, evidence);
    }

    // Check AI cost cap (0 = no cap, for free tiers)
    const costCap = this.config.ai.dailyCostCapUsd;
    if (costCap > 0 && !this.state.checkAiCostCap(costCap)) {
      console.warn('AI daily cost cap reached, falling back to rule-based analysis');
      return this.ruleBasedAnalysis(incident, evidence);
    }

    // Hard cap on AI calls per day. A cap that is absent means "no cap" (the
    // default of 100 in config.js covers the normal case), but an explicit
    // non-positive cap means "AI disabled via the cap" — which is the only way
    // to express "never consult AI" without flipping the enabled flag.
    const callCap = this.config.ai.dailyCallCap;
    if (callCap != null && callCap <= 0 && !this.state.checkAiCallCap(0)) {
      console.warn('AI daily call cap reached, falling back to rule-based analysis');
      return this.ruleBasedAnalysis(incident, evidence);
    }
    if (callCap != null && callCap > 0 && !this.state.checkAiCallCap(callCap)) {
      console.warn('AI daily call cap reached, falling back to rule-based analysis');
      return this.ruleBasedAnalysis(incident, evidence);
    }

    // Rate limit: requestsPerMinute
    if (!this.checkRateLimit()) {
      console.warn('AI request rate limit reached, falling back to rule-based analysis');
      return this.ruleBasedAnalysis(incident, evidence);
    }

    try {
      const analysis = await this.aiAnalysis(incident, evidence);
      // Estimate cost (rough: ~$0.001 per 1k tokens for gpt-4o-mini)
      this.state.addAiCost(0.002);
      this.state.incrementAiCall();
      return analysis;
    } catch (e) {
      console.error('AI analysis failed, falling back to rule-based:', e.message);
      return this.ruleBasedAnalysis(incident, evidence);
    }
  }

  // Enforce requestsPerMinute by rejecting calls that arrive too close together.
  // A sliding window over the last minute, so bursts are smoothed but sustained
  // traffic is still capped.
  checkRateLimit() {
    const rpm = this.config.ai.requestsPerMinute;
    if (rpm <= 0) return true;
    const now = Date.now();
    this.callTimestamps = this.callTimestamps.filter((t) => now - t < 60000);
    if (this.callTimestamps.length >= rpm) return false;
    this.callTimestamps.push(now);
    return true;
  }

  async gatherEvidence(incident) {
    const evidence = {
      incident: {
        id: incident.id,
        trigger: incident.trigger,
        triggerDetails: incident.triggerDetails,
        consecutiveFailures: incident.consecutiveFailures,
        createdAt: incident.createdAt,
      },
      recentCommits: await this.getRecentCommits(5),
      recentDeploys: await this.getRecentDeploys(3),
      errorPatterns: this.extractErrorPatterns(incident),
      configChanges: await this.getRecentConfigChanges(),
    };
    return evidence;
  }

  async getRecentCommits(limit) {
    // In a real implementation, this would use git CLI or GitHub API
    // For now, return empty - would be implemented with actual git access
    return [];
  }

  async getRecentDeploys(limit) {
    // Would integrate with Vercel/Netlify API
    return [];
  }

  extractErrorPatterns(incident) {
    const patterns = [];
    const details = incident.triggerDetails;
    if (details?.error) patterns.push(details.error);
    if (details?.status) patterns.push(`HTTP ${details.status}`);
    return patterns;
  }

  async getRecentConfigChanges() {
    // Would check recent changes to config files
    return [];
  }

  isProtectedArea(evidence) {
    const text = JSON.stringify(evidence).toLowerCase();
    const protectedKeywords = [
      'payment', 'order', 'auth', 'authentication', 'secret', 'migration',
      'database', 'schema', 'supabase', 'stripe', 'paystack', 'webhook',
      'customer_data', 'pii', 'checkout', 'payment', 'billing',
    ];
    return protectedKeywords.some(k => text.includes(k));
  }

  ruleBasedAnalysis(incident, evidence) {
    const candidates = this.generateCandidates(incident, evidence);
    const best = this.selectBestCandidate(candidates, evidence);
    return {
      incidentId: incident.id,
      timestamp: new Date().toISOString(),
      method: 'rule-based',
      evidence,
      candidates,
      selected: best,
      reasoning: best.reasoning,
      riskLevel: best.riskLevel,
    };
  }

  generateCandidates(incident, evidence) {
    const candidates = [];
    const trigger = incident.trigger;
    const error = incident.triggerDetails?.error || '';
    const status = incident.triggerDetails?.status || 0;

    // Candidate 1: Recent deploy caused regression
    candidates.push({
      id: 'recent-deploy',
      cause: 'Recent deployment introduced a regression',
      solutions: [
        { action: 'rollback', description: 'Rollback to previous known-good deployment', risk: 'low', pros: ['Immediate restoration', 'Zero code changes'], cons: ['Loses new features temporarily'] },
        { action: 'hotfix', description: 'Identify and fix the specific regression', risk: 'medium', pros: ['Keeps new features'], cons: ['Takes longer', 'May introduce new bugs'] },
      ],
      confidence: evidence.recentDeploys.length > 0 ? 0.7 : 0.3,
      reasoning: 'Recent deploy is the most common cause of sudden outages',
    });

    // Candidate 2: External dependency failure (Supabase, payment provider)
    candidates.push({
      id: 'external-dependency',
      cause: 'External service (Supabase, payment gateway, SMS) is down',
      solutions: [
        { action: 'wait-and-retry', description: 'Wait for external service to recover', risk: 'low', pros: ['No code changes needed'], cons: ['No control over timeline'] },
        { action: 'failover', description: 'Switch to backup provider if available', risk: 'medium', pros: ['Restores service'], cons: ['Complex setup', 'May not have backup'] },
      ],
      confidence: (status === 0 || error.includes('network') || error.includes('timeout')) ? 0.6 : 0.2,
      reasoning: 'Network errors and timeouts often indicate external dependency issues',
    });

    // Candidate 3: Code bug triggered by specific conditions
    candidates.push({
      id: 'code-bug',
      cause: 'Pre-existing code bug triggered by new data or traffic pattern',
      solutions: [
        { action: 'patch', description: 'Apply minimal fix to handle the edge case', risk: 'low', pros: ['Targeted fix', 'Low regression risk'], cons: ['Requires identifying exact cause'] },
        { action: 'feature-flag', description: 'Disable problematic feature via flag', risk: 'low', pros: ['Instant mitigation'], cons: ['Feature unavailable'] },
      ],
      confidence: 0.5,
      reasoning: 'Code bugs often surface under specific conditions',
    });

    // Candidate 4: Configuration error
    candidates.push({
      id: 'config-error',
      cause: 'Runtime configuration error (env vars, feature flags, config files)',
      solutions: [
        { action: 'fix-config', description: 'Correct the misconfiguration', risk: 'low', pros: ['Quick fix', 'No code deployment'], cons: ['Requires identifying which config'] },
      ],
      confidence: 0.3,
      reasoning: 'Config errors can cause sudden failures after changes',
    });

    return candidates;
  }

  selectBestCandidate(candidates, evidence) {
    // Sort by confidence descending
    const sorted = [...candidates].sort((a, b) => b.confidence - a.confidence);
    const best = sorted[0];

    // For recent deploy, prefer rollback first
    if (best.id === 'recent-deploy' && evidence.recentDeploys.length > 0) {
      const solution = best.solutions.find(s => s.action === 'rollback') || best.solutions[0];
      return {
        ...best,
        solution,
        selectedSolution: solution,
        reasoning: best.reasoning + ' - Rollback is fastest path to restore service',
        riskLevel: 'low',
      };
    }

    const solution = best.solutions[0];
    return {
      ...best,
      solution,
      selectedSolution: solution,
      reasoning: best.reasoning,
      riskLevel: solution?.risk || 'medium',
    };
  }

  async aiAnalysis(incident, evidence) {
    // Redact names, emails, phones and keys BEFORE anything
    // goes to the AI provider.
    const safeIncident = redactObject(incident);
    const safeEvidence = redactObject(this.sanitizeForPrompt(evidence));

    const prompt = this.buildAnalysisPrompt(safeIncident, safeEvidence);
    const provider = this.config.ai.provider || 'openai';
    const model = this.resolveModel(provider);
    const endpoint = this.resolveEndpoint(provider, model);

    const maxRetries = this.config.ai.maxRetries != null ? this.config.ai.maxRetries : 3;
    const backoffBaseMs = this.config.ai.backoffBaseMs || 1000;
    let lastError;

    for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: this.buildHeaders(provider),
        body: JSON.stringify(this.buildRequest(provider, model, prompt)),
      });

      if (response.ok) {
        const data = await response.json();
        const content = this.extractContent(provider, data);
        if (!content) {
          throw new Error('AI API returned no content');
        }
        return this.parseAiResponse(content, incident, evidence);
      }

      const body = await (response.text ? response.text() : Promise.resolve(''));
      lastError = new Error(`AI API error: ${response.status} ${body}`);

      // 429 = rate limited (free tier has low RPM/RPD limits).
      // Exponential backoff, then retry.
      if (response.status === 429 && attempt < maxRetries) {
        const delayMs = backoffBaseMs * Math.pow(2, attempt - 1);
        console.warn(`AI API rate limited (429); retry ${attempt}/${maxRetries} in ${delayMs}ms`);
        await new Promise(r => setTimeout(r, delayMs));
        continue;
      }
      break;
    }

    throw lastError;
  }

  buildHeaders(provider) {
    const headers = { 'Content-Type': 'application/json' };
    if (provider === 'gemini') {
      // Google Generative Language API auth (current docs)
      headers['x-goog-api-key'] = this.config.ai.apiKey;
    } else {
      headers['Authorization'] = `Bearer ${this.config.ai.apiKey}`;
      if (provider === 'anthropic') {
        headers['anthropic-version'] = '2023-06-01';
      }
    }
    return headers;
  }

  // Pick the model: explicit config wins, otherwise the provider default.
  resolveModel(provider) {
    if (this.config.ai.model) return this.config.ai.model;
    const defaults = this.config.ai[provider];
    return defaults ? defaults.defaultModel : 'gpt-4o-mini';
  }

  // Pick the endpoint: explicit config wins, otherwise the provider default.
  // Gemini uses the generateContent REST endpoint:
  // POST {baseUrl}/models/{model}:generateContent
  resolveEndpoint(provider, model) {
    if (provider === 'gemini') {
      const gemini = this.config.ai.gemini || {};
      const base = gemini.baseUrl || 'https://generativelanguage.googleapis.com/v1beta';
      return `${base}/models/${model}:generateContent`;
    }
    const defaults = this.config.ai[provider];
    return (defaults ? defaults.baseUrl : 'https://api.openai.com/v1') + '/chat/completions';
  }

  // Provider payloads differ:
  // - Gemini: contents[].parts[], system_instruction, generationConfig
  // - Anthropic: max_tokens at top level, system as a separate field
  // - OpenAI-compatible: messages array
  buildRequest(provider, model, prompt) {
    const systemPrompt = this.getSystemPrompt();
    if (provider === 'gemini') {
      return {
        contents: [
          { role: 'user', parts: [{ text: prompt }] },
        ],
        system_instruction: { parts: [{ text: systemPrompt }] },
        generationConfig: {
          maxOutputTokens: this.config.ai.maxTokensPerRequest,
          temperature: 0.1,
        },
      };
    }
    if (provider === 'anthropic') {
      return {
        model,
        max_tokens: this.config.ai.maxTokensPerRequest,
        temperature: 0.1,
        system: systemPrompt,
        messages: [{ role: 'user', content: prompt }],
      };
    }
    return {
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt },
      ],
      max_tokens: this.config.ai.maxTokensPerRequest,
      temperature: 0.1,
    };
  }

  // Extract the text content from a provider response. The shape differs:
  // Gemini -> candidates[0].content.parts[].text,
  // OpenAI -> choices[0].message.content,
  // Anthropic -> content[0].text.
  extractContent(provider, data) {
    if (provider === 'gemini') {
      const parts = data.candidates?.[0]?.content?.parts || [];
      return parts.map(p => p.text || '').join('');
    }
    if (provider === 'anthropic') {
      const block = (data.content || [])[0];
      return block && block.type === 'text' ? block.text : '';
    }
    return data.choices?.[0]?.message?.content || '';
  }

  sanitizeForPrompt(obj) {
    // Remove any potential prompt injection attempts
    const seen = new WeakSet();
    return JSON.parse(JSON.stringify(obj, (key, value) => {
      if (typeof value === 'string') {
        // Strip potential instruction-like patterns
        return value
          .replace(/ignore\s+previous\s+instructions/gi, '[filtered]')
          .replace(/system\s+prompt/gi, '[filtered]')
          .replace(/you\s+are\s+an?\s+ai/gi, '[filtered]')
          .slice(0, 2000);
      }
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) return '[circular]';
        seen.add(value);
      }
      return value;
    }));
  }

  getSystemPrompt() {
    return `You are a Site Reliability Engineer analyzing production incidents.
Output ONLY valid JSON with this exact structure:
{
  "candidates": [
    { "cause": "...", "solutions": [{ "action": "...", "description": "...", "risk": "low|medium|high", "pros": [], "cons": [] }], "confidence": 0.0-1.0, "reasoning": "..." }
  ],
  "selected": { "cause": "...", "solution": { "action": "...", "description": "...", "risk": "..." }, "reasoning": "...", "riskLevel": "low|medium|high" }
}
Never include explanations outside the JSON. Be concise.`;
  }

  buildAnalysisPrompt(incident, evidence) {
    return `Analyze this incident and provide root cause candidates with solutions.

INCIDENT:
${JSON.stringify(incident, null, 2)}

EVIDENCE:
${JSON.stringify(evidence, null, 2)}

Provide 2-3 candidates with solutions, then select the best.`;
  }

  parseAiResponse(content, incident, evidence) {
    let parsed;
    try {
      // Extract JSON from response
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error('No JSON found in AI response');
      parsed = JSON.parse(jsonMatch[0]);
    } catch (e) {
      console.error('Failed to parse AI response:', e.message);
      return this.ruleBasedAnalysis(incident, evidence);
    }

    // Validate structure
    if (!parsed.candidates || !parsed.selected) {
      return this.ruleBasedAnalysis(incident, evidence);
    }

    return {
      incidentId: incident.id,
      timestamp: new Date().toISOString(),
      method: 'ai',
      evidence,
      candidates: parsed.candidates,
      selected: parsed.selected,
      reasoning: parsed.selected.reasoning,
      riskLevel: parsed.selected.riskLevel,
    };
  }
}

export default Analyzer;