import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: vi.fn(),
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'admin-user-id' } }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: 'mock-token' } }, error: null }),
    },
  },
}));

vi.mock('../lib/safeUrl', () => ({
  safeExternalUrl: vi.fn(() => true),
}));

import { fetchAllCustomers, updateOrderStatus } from './admin.js';
import { supabase } from '../lib/supabaseClient.js';

const originalFetch = global.fetch;

const createMockQuery = (result) => {
  const promise = Promise.resolve(result);
  const chain = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    not: vi.fn().mockReturnThis(),
    is: vi.fn().mockReturnThis(),
    in: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    lte: vi.fn().mockReturnThis(),
    neq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockReturnValue(promise),
    single: vi.fn().mockReturnValue(promise),
    limit: vi.fn().mockReturnValue(promise),
    update: vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue(promise),
    }),
    insert: vi.fn().mockReturnValue(promise),
  };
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

describe('updateOrderStatus', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    global.fetch = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({ ok: true }) });
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('calls order-status-notifications when status is "packaged"', async () => {
    const orderId = 'order-123';
    const mockOrder = {
      id: orderId,
      order_number: 'TSB-001',
      customer_name: 'Test User',
      customer_email: 'test@example.com',
      customer_phone: '0241234567',
      total: 100,
      delivery_region: 'Greater Accra',
      delivery_city: 'Accra',
      delivery_area: 'East Legon',
      delivery_digital_address: 'GA-123-4567',
    };

    const updateChain = createMockQuery({ error: null });
    const historyChain = createMockQuery({ error: null });
    const activityChain = createMockQuery({ error: null });
    const historyCheckChain = createMockQuery({ data: [], error: null });
    const orderFetchChain = createMockQuery({ data: mockOrder, error: null });

    supabase.from
      .mockReturnValueOnce(updateChain)
      .mockReturnValueOnce(historyChain)
      .mockReturnValueOnce(activityChain)
      .mockReturnValueOnce(historyCheckChain)
      .mockReturnValueOnce(orderFetchChain);

    await updateOrderStatus(orderId, 'packaged', 'Ready for delivery');

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const fetchCall = global.fetch.mock.calls[0];
    expect(fetchCall[0]).toContain('/functions/v1/order-status-notifications');
    expect(JSON.parse(fetchCall[1].body)).toEqual({ orderId, status: 'packaged' });
  });

  it('does not call order-status-notifications when status is "processing"', async () => {
    const orderId = 'order-123';

    const updateChain = createMockQuery({ error: null });
    const historyChain = createMockQuery({ error: null });
    const activityChain = createMockQuery({ error: null });

    supabase.from
      .mockReturnValueOnce(updateChain)
      .mockReturnValueOnce(historyChain)
      .mockReturnValueOnce(activityChain);

    await updateOrderStatus(orderId, 'processing', 'Being prepared');

    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('does not send packaged SMS if order already has earlier packaged status in history', async () => {
    const orderId = 'order-123';
    const mockOrder = {
      id: orderId,
      order_number: 'TSB-001',
      customer_name: 'Test User',
      customer_email: 'test@example.com',
      customer_phone: '0241234567',
      total: 100,
      delivery_region: 'Greater Accra',
      delivery_city: 'Accra',
      delivery_area: 'East Legon',
      delivery_digital_address: 'GA-123-4567',
    };

    const updateChain = createMockQuery({ error: null });
    const historyChain = createMockQuery({ error: null });
    const activityChain = createMockQuery({ error: null });
    // Mock 2 packaged rows (1 previous + 1 new from this update) to trigger skip
    const historyCheckChain = createMockQuery({ data: [{ status: 'packaged', created_at: '2024-01-01T00:00:00Z' }, { status: 'packaged', created_at: '2024-01-02T00:00:00Z' }], error: null });
    const orderFetchChain = createMockQuery({ data: mockOrder, error: null });

    supabase.from
      .mockReturnValueOnce(updateChain)
      .mockReturnValueOnce(historyChain)
      .mockReturnValueOnce(activityChain)
      .mockReturnValueOnce(historyCheckChain)
      .mockReturnValueOnce(orderFetchChain);

    await updateOrderStatus(orderId, 'packaged', 'Repackaged');

    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('sends packaged SMS on first packaged status even if history check runs', async () => {
    const orderId = 'order-123';
    const mockOrder = {
      id: orderId,
      order_number: 'TSB-001',
      customer_name: 'Test User',
      customer_email: 'test@example.com',
      customer_phone: '0241234567',
      total: 100,
      delivery_region: 'Greater Accra',
      delivery_city: 'Accra',
      delivery_area: 'East Legon',
      delivery_digital_address: 'GA-123-4567',
    };

    const updateChain = createMockQuery({ error: null });
    const historyChain = createMockQuery({ error: null });
    const activityChain = createMockQuery({ error: null });
    const historyCheckChain = createMockQuery({ data: [], error: null });
    const orderFetchChain = createMockQuery({ data: mockOrder, error: null });

    supabase.from
      .mockReturnValueOnce(updateChain)
      .mockReturnValueOnce(historyChain)
      .mockReturnValueOnce(activityChain)
      .mockReturnValueOnce(historyCheckChain)
      .mockReturnValueOnce(orderFetchChain);

    await updateOrderStatus(orderId, 'packaged', 'First time packaged');

    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});