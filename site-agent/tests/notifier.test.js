import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Notifier } from '../lib/notifier.js';
import { StateManager } from '../lib/state.js';
import { DryRunSmsAdapter } from '../lib/sms-adapter.js';
import fs from 'fs';
import os from 'os';
import path from 'path';

describe('Notifier', () => {
  let notifier;
  let stateManager;
  let smsAdapter;
  let stateFile;
  const config = {
    sms: {
      provider: 'dry-run',
      adminPhone: '+233541988028',
      alternateAdminPhone: '+233541988029',
      dailySmsCap: 100,
      maxRecipientsPerIncident: 50,
      customerSmsDelayMinutes: 5,
      customerOrderWindowDays: 30,
      customerSmsEnabled: true,
    },
    supabase: {
      url: '',
      serviceRoleKey: '',
    },
    paths: {
      stateFile,
    },
  };

  beforeEach(() => {
    stateFile = path.join(os.tmpdir(), `test-state-notifier-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
    config.paths.stateFile = stateFile;
    stateManager = new StateManager({ stateFile: config.paths.stateFile });
    stateManager.state.incidents = {};
    stateManager.state.dailyCounters = {};
    stateManager.save();

    smsAdapter = new DryRunSmsAdapter();
    notifier = new Notifier({ config, smsAdapter, stateManager });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (fs.existsSync(stateFile)) fs.unlinkSync(stateFile);
  });

  describe('sendAdminAlert', () => {
    it('sends to both admin phones by default', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'home',
        severity: 'critical',
      });

      const results = await notifier.sendAdminAlert(incident, 'detected', { url: 'https://example.com' });

      expect(results.length).toBe(2);
      expect(results[0].success).toBe(true);
      expect(results[1].success).toBe(true);
    });

    it('skips empty phone numbers', async () => {
      const configNoAlt = { ...config, sms: { ...config.sms, alternateAdminPhone: '' } };
      notifier = new Notifier({ config: configNoAlt, smsAdapter, stateManager });

      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const results = await notifier.sendAdminAlert(incident, 'detected');

      expect(results.length).toBe(1);
    });

    it('deduplicates - does not resend same alert type to same phone', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });

      await notifier.sendAdminAlert(incident, 'detected');
      const results = await notifier.sendAdminAlert(incident, 'detected');

      // Second call should skip all (already sent)
      expect(results.length).toBe(0);
    });

    it('respects daily SMS cap', async () => {
      stateManager.incrementDailyCounter('smsCount', 100); // at cap

      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const results = await notifier.sendAdminAlert(incident, 'detected');

      expect(results.length).toBe(0);
    });

    it('increments daily SMS counter on send', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      await notifier.sendAdminAlert(incident, 'detected');

      expect(stateManager.getDailyCounter('smsCount')).toBe(2); // 2 phones
    });

    it('builds correct message for each type', async () => {
      const incident = stateManager.createIncident({
        id: 'inc-test-123',
        trigger: 'checkout',
        severity: 'critical',
      });

      const detectedMsg = notifier.buildAdminMessage(incident, 'detected', { url: 'https://example.com/checkout' });
      expect(detectedMsg).toContain('inc-test-123');
      expect(detectedMsg).toContain('checkout');
      expect(detectedMsg).toContain('DETECTED');

      const confirmedMsg = notifier.buildAdminMessage(incident, 'confirmed');
      expect(confirmedMsg).toContain('CONFIRMED');
      expect(confirmedMsg).toContain('Protected: NO');

      const fixedMsg = notifier.buildAdminMessage(incident, 'fixed', { action: 'rollback' });
      expect(fixedMsg).toContain('FIXED');
      expect(fixedMsg).toContain('rollback');
    });
  });

  describe('sendCustomerAlerts', () => {
    it('returns empty array for no customers', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'home' });
      const results = await notifier.sendCustomerAlerts(incident, [], 'down');
      expect(results.length).toBe(0);
    });

    it('deduplicates - does not send "down" twice to same customer', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'checkout' });
      const customers = [{ phone: '+233541988030', hash: 'hash1' }];

      await notifier.sendCustomerAlerts(incident, customers, 'down');
      const results = await notifier.sendCustomerAlerts(incident, customers, 'down');

      expect(results.length).toBe(0);
    });

    it('does not send "fixed" if "down" was never sent', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'checkout' });
      const customers = [{ phone: '+233541988030', hash: 'hash1' }];

      const results = await notifier.sendCustomerAlerts(incident, customers, 'fixed');
      expect(results.length).toBe(0);
    });

    it('sends "fixed" after "down" was sent', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'checkout' });
      const customers = [{ phone: '+233541988030', hash: 'hash1' }];

      await notifier.sendCustomerAlerts(incident, customers, 'down');
      const results = await notifier.sendCustomerAlerts(incident, customers, 'fixed');

      expect(results.length).toBe(1);
      expect(results[0].success).toBe(true);
    });

    it('respects maxRecipientsPerIncident cap', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'checkout' });
      const customers = Array.from({ length: 60 }, (_, i) => ({
        phone: `+2335419880${i.toString().padStart(2, '0')}`,
        hash: `hash${i}`,
      }));

      const results = await notifier.sendCustomerAlerts(incident, customers, 'down');
      expect(results.length).toBe(50); // maxRecipientsPerIncident = 50
    });

    it('respects daily SMS cap', async () => {
      stateManager.incrementDailyCounter('smsCount', 99); // near cap
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'checkout' });
      const customers = [
        { phone: '+233541988030', hash: 'hash1' },
        { phone: '+233541988031', hash: 'hash2' },
      ];

      const results = await notifier.sendCustomerAlerts(incident, customers, 'down');
      expect(results.length).toBe(1); // Only 1 can be sent before hitting cap of 100
    });

    it('builds correct customer messages', () => {
      const downMsg = notifier.buildCustomerMessage('down');
      expect(downMsg).toContain('TheStrandBrand');
      expect(downMsg).toContain('temporarily down');
      expect(downMsg).toContain('Sorry for the inconvenience');

      const fixedMsg = notifier.buildCustomerMessage('fixed');
      expect(fixedMsg).toContain('TheStrandBrand');
      expect(fixedMsg).toContain('working again');
      expect(fixedMsg).toContain('Thank you for your patience');
    });
  });

  describe('hashPhone', () => {
    it('produces consistent hash for same phone', () => {
      const hash1 = notifier.hashPhone('+233541988028');
      const hash2 = notifier.hashPhone('+233541988028');
      expect(hash1).toBe(hash2);
      expect(hash1.length).toBe(16);
    });

    it('produces different hashes for different phones', () => {
      const hash1 = notifier.hashPhone('+233541988028');
      const hash2 = notifier.hashPhone('+233541988029');
      expect(hash1).not.toBe(hash2);
    });
  });

  describe('getAffectedCustomers', () => {
    it('returns empty when Supabase not configured', async () => {
      const incident = stateManager.createIncident({ id: 'inc-test-123', trigger: 'checkout' });
      const customers = await notifier.getAffectedCustomers(incident);
      expect(customers).toEqual([]);
    });
  });
});