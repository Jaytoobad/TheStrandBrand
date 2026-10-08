// site-agent/lib/analyzer.js
// AI-powered root cause analysis and fix planning.

export class Analyzer {
  constructor({ config, stateManager }) {
    this.config = config;
    this.state = stateManager;
    this.aiEnabled = !!config.ai.apiKey;
  }

  async analyze(incident) {
    // Gather evidence
    const evidence = await this.gatherEvidence(incident);

    // Check if protected area
    const protectedArea = this.isProtectedArea(evidence);
    this.state.updateIncident(incident.id, { protectedArea });

    // If no AI, do rule-based analysis
    if (!this.aiEnabled) {
      return this.ruleBasedAnalysis(incident, evidence);
    }

    // Check AI cost cap
    if (!this.state.checkAiCostCap(this.config.ai.dailyCostCapUsd)) {
      console.warn('AI daily cost cap reached, falling back to rule-based analysis');
      return this.ruleBasedAnalysis(incident, evidence);
    }

    try {
      const analysis = await this.aiAnalysis(incident, evidence);
      // Estimate cost (rough: ~$0.001 per 1k tokens for gpt-4o-mini)
      this.state.addAiCost(0.002);
      return analysis;
    } catch (e) {
      console.error('AI analysis failed, falling back to rule-based:', e.message);
      return this.ruleBasedAnalysis(incident, evidence);
    }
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
    // Sanitize evidence for prompt injection protection
    const safeEvidence = this.sanitizeForPrompt(evidence);

    const prompt = this.buildAnalysisPrompt(incident, safeEvidence);

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${this.config.ai.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.config.ai.model,
        messages: [
          { role: 'system', content: this.getSystemPrompt() },
          { role: 'user', content: prompt },
        ],
        max_tokens: this.config.ai.maxTokensPerRequest,
        temperature: 0.1,
      }),
    });

    if (!response.ok) {
      throw new Error(`AI API error: ${response.status} ${await response.text()}`);
    }

    const data = await response.json();
    const content = data.choices[0]?.message?.content || '';

    return this.parseAiResponse(content, incident, evidence);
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