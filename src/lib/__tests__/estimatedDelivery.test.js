import { describe, it, expect, vi } from 'vitest';
import {
  ESTIMATED_DELIVERY,
  addCalendarDays,
  formatDeliveryDate,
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
    it('formats date as "DD MMM YYYY"', () => {
      const date = new Date('2026-10-18T00:00:00');
      expect(formatDeliveryDate(date)).toBe('18 Oct 2026');
    });

    it('formats month rollover date', () => {
      const date = new Date('2026-11-03T00:00:00');
      expect(formatDeliveryDate(date)).toBe('03 Nov 2026');
    });

    it('formats year rollover date', () => {
      const date = new Date('2027-01-06T00:00:00');
      expect(formatDeliveryDate(date)).toBe('06 Jan 2027');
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
      expect(result.start).toBe('03 Nov 2026');
      expect(result.end).toBe('07 Nov 2026');
    });

    it('handles year rollover', () => {
      const result = getEstimatedDeliveryRange('2026-12-28');
      expect(result.start).toBe('06 Jan 2027');
      expect(result.end).toBe('10 Jan 2027');
    });

    it('returns null for invalid date string', () => {
      expect(getEstimatedDeliveryRange('invalid')).toBeNull();
    });

    it('returns null for undefined', () => {
      expect(getEstimatedDeliveryRange(undefined)).toBeNull();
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
  });
});