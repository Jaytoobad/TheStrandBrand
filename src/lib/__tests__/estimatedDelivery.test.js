import { describe, it, expect, vi } from 'vitest';
import {
  ESTIMATED_DELIVERY,
  addCalendarDays,
  formatDeliveryDate,
  formatOrderDateShort,
  todayAccraDateString,
  getEstimatedDeliveryRange,
} from '../estimatedDelivery';

describe('estimatedDelivery', () => {
  describe('ESTIMATED_DELIVERY config', () => {
    it('has START_DAYS = 9 and END_DAYS = 13', () => {
      expect(ESTIMATED_DELIVERY.START_DAYS).toBe(9);
      expect(ESTIMATED_DELIVERY.END_DAYS).toBe(13);
    });
  });

  describe('addCalendarDays', () => {
    it('adds days correctly', () => {
      const base = new Date('2026-10-09T00:00:00');
      const result = addCalendarDays(base, 9);
      expect(result.getDate()).toBe(18);
      expect(result.getMonth()).toBe(9); // October (0-indexed)
      expect(result.getFullYear()).toBe(2026);
    });

    it('handles month rollover', () => {
      const base = new Date('2026-10-25T00:00:00');
      const result = addCalendarDays(base, 9);
      expect(result.getDate()).toBe(3);
      expect(result.getMonth()).toBe(10); // November
      expect(result.getFullYear()).toBe(2026);
    });

    it('handles year rollover', () => {
      const base = new Date('2026-12-28T00:00:00');
      const result = addCalendarDays(base, 9);
      expect(result.getDate()).toBe(6);
      expect(result.getMonth()).toBe(0); // January
      expect(result.getFullYear()).toBe(2027);
    });
  });

  describe('formatDeliveryDate', () => {
    it('formats date as "18 Oct 2026" with no leading zero', () => {
      const date = new Date('2026-10-18T00:00:00');
      expect(formatDeliveryDate(date)).toBe('18 Oct 2026');
    });

    it('formats month rollover date without leading zero', () => {
      const date = new Date('2026-11-03T00:00:00');
      expect(formatDeliveryDate(date)).toBe('3 Nov 2026');
    });

    it('formats year rollover date without leading zero', () => {
      const date = new Date('2027-01-06T00:00:00');
      expect(formatDeliveryDate(date)).toBe('6 Jan 2027');
    });
  });

  describe('formatOrderDateShort', () => {
    it('formats the Accra calendar date as "10 Oct" with no leading zero', () => {
      const date = new Date('2026-10-09T04:00:00Z');
      expect(formatOrderDateShort(date)).toBe('9 Oct');
    });
  });

  describe('todayAccraDateString', () => {
    it('returns a parseable YYYY-MM-DD string', () => {
      const today = todayAccraDateString();
      expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(getEstimatedDeliveryRange(today)).not.toBeNull();
    });
  });

  describe('getEstimatedDeliveryRange', () => {
    it('returns correct range for 2026-10-09', () => {
      const result = getEstimatedDeliveryRange('2026-10-09');
      expect(result).toEqual({
        start: '18 Oct 2026',
        end: '22 Oct 2026',
      });
    });

    it('handles month rollover', () => {
      const result = getEstimatedDeliveryRange('2026-10-25');
      expect(result.start).toBe('3 Nov 2026');
      expect(result.end).toBe('7 Nov 2026');
    });

    it('handles year rollover', () => {
      const result = getEstimatedDeliveryRange('2026-12-28');
      expect(result.start).toBe('6 Jan 2027');
      expect(result.end).toBe('10 Jan 2027');
    });

    it('returns null for invalid date string', () => {
      expect(getEstimatedDeliveryRange('invalid')).toBeNull();
    });

    it('returns null for null', () => {
      expect(getEstimatedDeliveryRange(null)).toBeNull();
    });

    it('returns null for empty string', () => {
      expect(getEstimatedDeliveryRange('')).toBeNull();
    });

    it('returns null for NaN date', () => {
      expect(getEstimatedDeliveryRange('not-a-date')).toBeNull();
    });

    // A UTC-5 browser still resolves the order's own calendar date in Accra,
    // so the estimate never shifts by a day for customers west of Greenwich.
    it('uses the Accra calendar date from a UTC-5 timestamp', () => {
      const result = getEstimatedDeliveryRange('2026-10-08T19:00:00-05:00');
      expect(result).toEqual({
        start: '18 Oct 2026',
        end: '22 Oct 2026',
      });
    });

    it('rolls the Accra date forward when an evening UTC-5 order spills into the next Accra day', () => {
      // 2026-10-08T23:00-05:00 = 2026-10-09T04:00Z, so the Accra calendar date is 9 Oct.
      const result = getEstimatedDeliveryRange('2026-10-08T23:00:00-05:00');
      expect(result).toEqual({
        start: '18 Oct 2026',
        end: '22 Oct 2026',
      });
    });
  });
});