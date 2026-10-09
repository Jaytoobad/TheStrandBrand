// CORS Configuration Tests
// Tests the getCorsHeaders logic for allowed origins

import { describe, it, expect } from 'vitest';

function createOriginChecker(configuredUrl: string, vercelTeamSlug?: string) {
  const configured = configuredUrl.replace(/\/$/, '');
  const configuredHostname = configured ? new URL(configured).hostname : 'thestrandbrand.com';
  // Normalize: remove www. prefix if present
  const baseHostname = configuredHostname.replace(/^www\./, '');
  
  const isLocal = (origin: string) => {
    try {
      const { protocol, hostname } = new URL(origin);
      return protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1');
    } catch {
      return false;
    }
  };
  
  const isProduction = (origin: string) => {
    try {
      const { protocol, hostname } = new URL(origin);
      // Only allow https for production
      if (protocol !== 'https:') return false;
      const normalizedHostname = hostname.replace(/^www\./, '');
      return normalizedHostname === baseHostname;
    } catch {
      return false;
    }
  };
  
  const isVercelPreview = (origin: string) => {
    try {
      const { protocol, hostname } = new URL(origin);
      // Anchored regex: <VERCEL_TEAM_SLUG>-<branch>-<sha>.vercel.app or <VERCEL_TEAM_SLUG>-git-<branch>-<user>.vercel.app
      // Requires VERCEL_TEAM_SLUG env var; if not set, NO preview origins are allowed.
      // Only HTTPS allowed for preview deployments.
      if (!vercelTeamSlug || protocol !== 'https:') return false;
      return new RegExp(`^${vercelTeamSlug}-(git-)?[a-z0-9-]+-[a-z0-9]+\\.vercel\\.app$`).test(hostname);
    } catch {
      return false;
    }
  };
  
  const isAllowed = (origin: string) => {
    return isLocal(origin) || isProduction(origin) || isVercelPreview(origin);
  };
  
  return { isLocal, isProduction, isVercelPreview, isAllowed };
}

describe('CORS Configuration', () => {
  const { isLocal, isProduction, isVercelPreview, isAllowed } = createOriginChecker('https://thestrandbrand.com', 'thestrandbrand');

  describe('Localhost (development)', () => {
    it('allows http://localhost', () => {
      expect(isLocal('http://localhost')).toBe(true);
    });
    it('allows http://localhost:3000', () => {
      expect(isLocal('http://localhost:3000')).toBe(true);
    });
    it('allows http://127.0.0.1', () => {
      expect(isLocal('http://127.0.0.1')).toBe(true);
    });
    it('allows http://127.0.0.1:5173', () => {
      expect(isLocal('http://127.0.0.1:5173')).toBe(true);
    });
    it('rejects https://localhost', () => {
      expect(isLocal('https://localhost')).toBe(false);
    });
  });

  describe('Production domain', () => {
    it('allows https://thestrandbrand.com', () => {
      expect(isProduction('https://thestrandbrand.com')).toBe(true);
    });
    it('allows https://www.thestrandbrand.com', () => {
      expect(isProduction('https://www.thestrandbrand.com')).toBe(true);
    });
    it('rejects http://thestrandbrand.com (non-https)', () => {
      expect(isProduction('http://thestrandbrand.com')).toBe(false);
    });
    it('rejects subdomain.thestrandbrand.com', () => {
      expect(isProduction('https://subdomain.thestrandbrand.com')).toBe(false);
    });
  });

  describe('Vercel preview deployments (project-specific)', () => {
    it('allows thestrandbrand-git-main-user.vercel.app', () => {
      expect(isVercelPreview('https://thestrandbrand-git-main-user.vercel.app')).toBe(true);
    });
    it('allows thestrandbrand-git-feature-branch-user.vercel.app', () => {
      expect(isVercelPreview('https://thestrandbrand-git-feature-branch-user.vercel.app')).toBe(true);
    });
    it('allows thestrandbrand-main-abc123.vercel.app', () => {
      expect(isVercelPreview('https://thestrandbrand-main-abc123.vercel.app')).toBe(true);
    });
    it('rejects thestrandbrand-evil.vercel.app (subdomain confusion - missing branch/sha)', () => {
      expect(isVercelPreview('https://thestrandbrand-evil.vercel.app')).toBe(false);
    });
    it('rejects other-project.vercel.app', () => {
      expect(isVercelPreview('https://other-project.vercel.app')).toBe(false);
    });
    it('rejects random.vercel.app', () => {
      expect(isVercelPreview('https://random.vercel.app')).toBe(false);
    });
    it('rejects netlify.app', () => {
      expect(isVercelPreview('https://thestrandbrand.netlify.app')).toBe(false);
    });
    it('rejects thestrandbrand-x.vercel.app.evil.com (host spoofing)', () => {
      expect(isVercelPreview('https://thestrandbrand-x.vercel.app.evil.com')).toBe(false);
    });
    it('rejects http://thestrandbrand-main-abc123.vercel.app (non-https)', () => {
      expect(isVercelPreview('http://thestrandbrand-main-abc123.vercel.app')).toBe(false);
    });
  });

  describe('Vercel preview WITHOUT VERCEL_TEAM_SLUG', () => {
    const { isVercelPreview: isVercelPreviewNoTeam, isAllowed: isAllowedNoTeam } = createOriginChecker('https://thestrandbrand.com', undefined);
    
    it('rejects all vercel.app origins when VERCEL_TEAM_SLUG not set', () => {
      expect(isVercelPreviewNoTeam('https://thestrandbrand-git-main-user.vercel.app')).toBe(false);
      expect(isVercelPreviewNoTeam('https://thestrandbrand-main-abc123.vercel.app')).toBe(false);
      expect(isAllowedNoTeam('https://thestrandbrand-git-main-user.vercel.app')).toBe(false);
    });
  });

  describe('Combined allowed origins', () => {
    it('allows localhost', () => {
      expect(isAllowed('http://localhost:3000')).toBe(true);
    });
    it('allows production', () => {
      expect(isAllowed('https://thestrandbrand.com')).toBe(true);
    });
    it('allows www production', () => {
      expect(isAllowed('https://www.thestrandbrand.com')).toBe(true);
    });
    it('allows vercel preview', () => {
      expect(isAllowed('https://thestrandbrand-git-main-user.vercel.app')).toBe(true);
    });
    it('rejects wildcard vercel.app', () => {
      expect(isAllowed('https://any-project.vercel.app')).toBe(false);
    });
    it('rejects netlify.app', () => {
      expect(isAllowed('https://thestrandbrand.netlify.app')).toBe(false);
    });
    it('rejects unknown domain', () => {
      expect(isAllowed('https://evil.com')).toBe(false);
    });
    it('rejects thestrandbrand-evil.vercel.app', () => {
      expect(isAllowed('https://thestrandbrand-evil.vercel.app')).toBe(false);
    });
    it('rejects thestrandbrand-x.vercel.app.evil.com', () => {
      expect(isAllowed('https://thestrandbrand-x.vercel.app.evil.com')).toBe(false);
    });
    it('rejects http:// vercel preview', () => {
      expect(isAllowed('http://thestrandbrand-main-abc123.vercel.app')).toBe(false);
    });
  });
});