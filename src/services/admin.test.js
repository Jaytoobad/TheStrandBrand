import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: vi.fn(),
  },
}));

import { fetchAllCustomers } from './admin.js';
import { supabase } from '../lib/supabaseClient.js';

const createMockQuery = (result) => {
  const promise = Promise.resolve(result);
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnValue(promise),
  };
  // Only terminal methods resolve - but we don't know which is terminal
  // So make all chainable methods return chain, and use a proxy to detect final call
  // Simpler: make all methods return chain, and the last one called returns promise
  // But we can't know which is last. Instead, make each method return a new chain that resolves on next terminal call
  
  // Actually, the real supabase client returns the same chain object, and only the final await triggers execution
  // So we need: chain.method().method().method() all return chain, but chain.then() or await chain triggers promise
  
  // Simplest fix: make the chain thenable
  chain.then = vi.fn().mockImplementation((onFulfilled) => promise.then(onFulfilled));
  chain.catch = vi.fn().mockImplementation((onRejected) => promise.catch(onRejected));
  chain.finally = vi.fn().mockImplementation((onFinally) => promise.finally(onFinally));
  
  return chain;
};

describe('fetchAllCustomers', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('includes guest customers from orders without user_id', async () => {
    const mockProfiles = [
      { id: 'user-1', email: 'registered@example.com', first_name: 'John', last_name: 'Doe', phone: '0241234567', created_at: '2024-01-01T00:00:00Z', role: 'customer' },
    ];
    const mockOrderUserIds = [{ user_id: 'user-1' }];
    const mockGuestOrders = [
      { customer_email: 'guest@example.com', customer_name: 'Jane Guest', customer_phone: '0247654321', total: '100.00', created_at: '2024-02-01T00:00:00Z' },
      { customer_email: 'guest@example.com', customer_name: 'Jane Guest', customer_phone: '0247654321', total: '50.00', created_at: '2024-03-01T00:00:00Z' },
    ];
    const mockRegisteredOrders = [
      { user_id: 'user-1', total: '200.00' },
    ];

    const q1 = createMockQuery({ data: mockProfiles, error: null });
    const q2 = createMockQuery({ data: mockOrderUserIds, error: null });
    const q3 = createMockQuery({ data: mockGuestOrders, error: null });
    const q4 = createMockQuery({ data: mockRegisteredOrders, error: null });

    supabase.from
      .mockReturnValueOnce(q1)
      .mockReturnValueOnce(q2)
      .mockReturnValueOnce(q3)
      .mockReturnValueOnce(q4);

    const customers = await fetchAllCustomers();
    expect(customers.length).toBe(2);
    const guest = customers.find(c => c.isGuest);
    expect(guest).toBeDefined();
    expect(guest.email).toBe('guest@example.com');
    expect(guest.orderCount).toBe(2);
    expect(guest.totalSpent).toBe(150);
    expect(guest.isGuest).toBe(true);
  });

  it('excludes guest orders when email matches registered user', async () => {
    const mockProfiles = [
      { id: 'user-1', email: 'registered@example.com', first_name: 'John', last_name: 'Doe', phone: '0241234567', created_at: '2024-01-01T00:00:00Z', role: 'customer' },
    ];
    const mockOrderUserIds = [{ user_id: 'user-1' }];
    const mockGuestOrders = [
      { customer_email: 'registered@example.com', customer_name: 'John Guest', customer_phone: '0247654321', total: '100.00', created_at: '2024-02-01T00:00:00Z' },
    ];
    const mockRegisteredOrders = [
      { user_id: 'user-1', total: '200.00' },
    ];

    const q1 = createMockQuery({ data: mockProfiles, error: null });
    const q2 = createMockQuery({ data: mockOrderUserIds, error: null });
    const q3 = createMockQuery({ data: mockGuestOrders, error: null });
    const q4 = createMockQuery({ data: mockRegisteredOrders, error: null });

    supabase.from
      .mockReturnValueOnce(q1)
      .mockReturnValueOnce(q2)
      .mockReturnValueOnce(q3)
      .mockReturnValueOnce(q4);

    const customers = await fetchAllCustomers();
    expect(customers.length).toBe(1);
    const registered = customers.find(c => !c.isGuest);
    expect(registered).toBeDefined();
    expect(registered.orderCount).toBe(1);
    expect(registered.totalSpent).toBe(200);
  });

  it('case-insensitive email matching for guest deduplication', async () => {
    const mockProfiles = [
      { id: 'user-1', email: 'TEST@EXAMPLE.COM', first_name: 'Test', last_name: 'User', phone: '0241234567', created_at: '2024-01-01T00:00:00Z', role: 'customer' },
    ];
    const mockOrderUserIds = [{ user_id: 'user-1' }];
    const mockGuestOrders = [
      { customer_email: 'test@example.com', customer_name: 'Test Guest', customer_phone: '0247654321', total: '100.00', created_at: '2024-02-01T00:00:00Z' },
    ];
    const mockRegisteredOrders = [];

    const q1 = createMockQuery({ data: mockProfiles, error: null });
    const q2 = createMockQuery({ data: mockOrderUserIds, error: null });
    const q3 = createMockQuery({ data: mockGuestOrders, error: null });
    const q4 = createMockQuery({ data: mockRegisteredOrders, error: null });

    supabase.from
      .mockReturnValueOnce(q1)
      .mockReturnValueOnce(q2)
      .mockReturnValueOnce(q3)
      .mockReturnValueOnce(q4);

    const customers = await fetchAllCustomers();
    expect(customers.length).toBe(1);
    expect(customers[0].isGuest).toBe(false);
  });
});