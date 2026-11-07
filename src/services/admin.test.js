import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

vi.mock('../lib/supabaseClient', () => ({
  supabase: {
    from: vi.fn(),
    storage: {
      from: vi.fn(),
    },
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'admin-user-id' } }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: { access_token: 'mock-token' } }, error: null }),
    },
  },
}));

vi.mock('../lib/safeUrl', () => ({
  safeExternalUrl: vi.fn(() => true),
}));

vi.mock('../lib/imageCompression', () => ({
  compressImage: vi.fn(),
}));

vi.mock('../lib/imageUrl', () => ({
  THUMB_WIDTH: 640,
  thumbPath: vi.fn((p) => p.replace(/\.[^./]+$/, '') + '.thumb.jpg'),
  BUCKET_PATH: '/storage/v1/object/public/product-images/',
}));

import { fetchAllCustomers, fetchAllOrders, updateOrderStatus, isOrderHiddenByStatus, orderHiddenSince, fetchAdminOrderById, generateMissingThumbnails } from './admin.js';
import { supabase } from '../lib/supabaseClient.js';
import { compressImage } from '../lib/imageCompression.js';
import { thumbPath, BUCKET_PATH } from '../lib/imageUrl.js';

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
    or: vi.fn().mockReturnThis(),
    and: vi.fn().mockReturnThis(),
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

// --- Admin order list: 24h hide of cancelled / expired (no deletes) ---

const BASE = '2026-10-11T22:00:00Z';
const NOW = Date.parse(BASE);
const order = (status, updated, created) => ({
  id: 'o-' + Math.random().toString(36).slice(2),
  order_number: 'TSB-001',
  status,
  updated_at: updated,
  created_at: created || updated,
  order_status_history: updated ? [{ status, created_at: updated }] : [],
});

describe('orderHiddenSince / isOrderHiddenByStatus', () => {
  it('returns null for statuses that are never hidden', () => {
    expect(orderHiddenSince(order('paid', BASE), NOW)).toBeNull();
    expect(orderHiddenSince(order('refunded', BASE), NOW)).toBeNull();
    expect(orderHiddenSince(order('pending_payment', BASE), NOW)).toBeNull();
    expect(isOrderHiddenByStatus(order('delivered', BASE), NOW)).toBe(false);
  });

  it('hides a cancelled order older than 24h (updated_at)', () => {
    const old = '2026-10-10T20:00:00Z'; // 26h before BASE
    expect(orderHiddenSince(order('cancelled', old), NOW)).not.toBeNull();
    expect(isOrderHiddenByStatus(order('cancelled', old), NOW)).toBe(true);
  });

  it('hides an expired order older than 24h (history timestamp)', () => {
    const old = '2026-10-10T20:00:00Z';
    expect(orderHiddenSince(order('expired', old), NOW)).not.toBeNull();
    expect(isOrderHiddenByStatus(order('expired', old), NOW)).toBe(true);
  });

  it('keeps a cancelled order visible at 23h59m (under the 24h window)', () => {
    const recent = '2026-10-11T22:01:00Z'; // 23h59m before BASE
    expect(orderHiddenSince(order('cancelled', recent), NOW)).not.toBeNull();
    expect(isOrderHiddenByStatus(order('cancelled', recent), NOW)).toBe(false);
  });

  it('keeps an expired order visible at 24h01m boundary is hidden', () => {
    const boundary = '2026-10-10T21:59:00Z'; // 24h01m before BASE
    expect(isOrderHiddenByStatus(order('expired', boundary), NOW)).toBe(true);
  });

  it('falls back to created_at when updated_at/history are absent', () => {
    const old = '2026-10-10T20:00:00Z';
    const o = { status: 'cancelled', updated_at: null, created_at: old, order_status_history: [] };
    expect(orderHiddenSince(o, NOW)).not.toBeNull();
    expect(isOrderHiddenByStatus(o, NOW)).toBe(true);
  });
});

describe('fetchAllOrders hiding rule', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('adds a server-side or() filter that hides old cancelled/expired rows by default', async () => {
    const chain = createMockQuery({ data: [], error: null });
    supabase.from.mockReturnValueOnce(chain);

    await fetchAllOrders();

    // Read the chain the service actually used back from the mock result,
    // rather than trusting the local variable (parallel runs can hand back
    // a different object from the same mock).
    const built = supabase.from.mock.results[0].value;
    expect(supabase.from).toHaveBeenCalledWith('orders');
    expect(built.select).toHaveBeenCalledWith('*, order_items(*), order_status_history(*)', { count: 'exact' });
    expect(built.or).toHaveBeenCalled();
    const orArg = built.or.mock.calls[0][0];
    // Exact filter string: flat or-list, no "or(" prefix, no ".and("
    expect(orArg).toMatch(/^status\.not\.in\.\(cancelled,expired\),updated_at\.gte\.\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    // No includeHidden flag -> the hiding filter is applied.
    expect(orArg).not.toContain('or(');
    expect(orArg).not.toContain('.and(');
  });

  it('does not add the hiding filter when includeHidden is true', async () => {
    const chain = createMockQuery({ data: [], error: null });
    supabase.from.mockReturnValueOnce(chain);

    await fetchAllOrders({ includeHidden: true });

    const built = supabase.from.mock.results[0].value;
    expect(built.or).not.toHaveBeenCalled();
  });

  it('still applies status / paymentStatus / search filters', async () => {
    const chain = createMockQuery({ data: [], error: null });
    supabase.from.mockReturnValueOnce(chain);

    await fetchAllOrders({ status: 'cancelled', paymentStatus: 'failed', search: 'abc' });

    const built = supabase.from.mock.results[0].value;
    expect(built.eq).toHaveBeenCalledWith('status', 'cancelled');
    expect(built.eq).toHaveBeenCalledWith('payment_status', 'failed');
    expect(built.or).toHaveBeenCalledWith(expect.stringContaining('abc'));
  });

  it('applies BOTH the hiding filter AND the search filter when search is provided', async () => {
    const chain = createMockQuery({ data: [], error: null });
    supabase.from.mockReturnValueOnce(chain);

    await fetchAllOrders({ search: 'TSB-123' });

    const built = supabase.from.mock.results[0].value;
    // Should have been called twice: once for hiding rule, once for search
    expect(built.or).toHaveBeenCalledTimes(2);
    const orCalls = built.or.mock.calls.map((c) => c[0]);
    // First call: hiding rule filter
    expect(orCalls[0]).toMatch(/^status\.not\.in\.\(cancelled,expired\),updated_at\.gte\.\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(orCalls[0]).not.toContain('or(');
    expect(orCalls[0]).not.toContain('.and(');
    // Second call: search filter
    expect(orCalls[1]).toContain('TSB-123');
    expect(orCalls[1]).toContain('order_number.ilike.%TSB-123%');
    expect(orCalls[1]).toContain('customer_name.ilike.%TSB-123%');
    expect(orCalls[1]).toContain('customer_email.ilike.%TSB-123%');
  });

  it('filter string has no ".and(" and balanced parentheses (parser-style)', async () => {
    const chain = createMockQuery({ data: [], error: null });
    supabase.from.mockReturnValueOnce(chain);

    await fetchAllOrders();

    const built = supabase.from.mock.results[0].value;
    const orArg = built.or.mock.calls[0][0];
    // No ".and(" substring
    expect(orArg).not.toContain('.and(');
    // Balanced parentheses: every '(' has a matching ')'
    const open = (orArg.match(/\(/g) || []).length;
    const close = (orArg.match(/\)/g) || []).length;
    expect(open).toBe(close);
    // Specifically: status.not.in.(cancelled,expired) has 1 pair
    expect(open).toBe(1);
  });
});

// --- generateMissingThumbnails ---

const createMockStorage = () => {
  const uploads = new Map();
  return {
    upload: vi.fn(async (path, file, options) => {
      if (uploads.has(path) && options.upsert === false) {
        return { error: { message: 'Duplicate' }, data: null };
      }
      uploads.set(path, { file, options });
      return { error: null, data: { path } };
    }),
    getPublicUrl: vi.fn((path) => ({ data: { publicUrl: `${BUCKET_PATH}${path}` } })),
    _uploads: uploads,
  };
};

const createMockFetch = (responses) => {
  let callIndex = 0;
  return vi.fn(async (url, options = {}) => {
    const response = responses[callIndex] || responses[responses.length - 1];
    callIndex++;
    return {
      ok: response.ok !== false,
      status: response.status || 200,
      blob: async () => response.blob || new Blob(['fake-image'], { type: 'image/jpeg' }),
      clone: function() { return this; },
      json: async () => response.json || {},
    };
  });
};

describe('generateMissingThumbnails', () => {
  let mockStorage;
  let mockFetch;

   beforeEach(() => {
    vi.clearAllMocks();
    // Reset supabase.from to clear any mockReturnValueOnce left by other describe blocks
    supabase.from.mockReset();
    mockStorage = createMockStorage();
    supabase.storage.from.mockReturnValue(mockStorage);
    mockFetch = createMockFetch([]);
    global.fetch = mockFetch;
    
    // Mock supabase.from to return proper Promises for the specific queries used in generateMissingThumbnails
    supabase.from.mockImplementation((table) => {
      if (table === 'product_images') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: [], error: null })),
        };
      }
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: [], error: null })),
        };
      }
      // Fallback for other tests
      return createMockQuery({ data: [], error: null });
    });
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('skips images that already have thumbnails', async () => {
    const productImages = [
      { url: `${BUCKET_PATH}product1/photo1.jpg` },
    ];
    const categories = [
      { image_url: `${BUCKET_PATH}categories/cat1.jpg` },
    ];

    // Create a completely fresh fetch mock for this test
    const testFetch = vi.fn(async (url, options = {}) => {
      return {
        ok: true,
        status: 200,
        clone: () => ({ json: () => Promise.resolve({}) }),
      };
    });
    global.fetch = testFetch;

    // Mock supabase.from for this test
    supabase.from.mockImplementation((table) => {
      if (table === 'product_images') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: productImages, error: null })),
        };
      }
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: categories, error: null })),
        };
      }
      return createMockQuery({ data: [], error: null });
    });

    const onProgress = vi.fn();
    const result = await generateMissingThumbnails(onProgress);

    // Restore global.fetch for other tests
    global.fetch = mockFetch;

    expect(result.created).toBe(0);
    expect(result.existed).toBe(2);
    expect(result.failed).toBe(0);
    expect(mockStorage.upload).not.toHaveBeenCalled();
    expect(compressImage).not.toHaveBeenCalled();
  });

  it('creates thumbnails for images missing them', async () => {
    const productImages = [
      { url: `${BUCKET_PATH}product1/photo1.jpg` },
    ];
    const categories = [];

    // First HEAD returns 404 (missing), then GET returns image blob
    let headCalled = false;
    mockFetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'HEAD') {
        headCalled = true;
        return { ok: false, status: 404, clone: () => ({ json: () => Promise.resolve({}) }) };
      }
      return { ok: true, status: 200, blob: async () => new Blob(['image-data'], { type: 'image/jpeg' }) };
    });

    compressImage.mockResolvedValue(new File(['thumb'], 'photo1.thumb.jpg', { type: 'image/jpeg' }));

    // Override the mock for this test
    supabase.from.mockImplementation((table) => {
      if (table === 'product_images') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: productImages, error: null })),
        };
      }
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: categories, error: null })),
        };
      }
      return createMockQuery({ data: [], error: null });
    });

    const onProgress = vi.fn();
    const result = await generateMissingThumbnails(onProgress);

    expect(result.created).toBe(1);
    expect(result.existed).toBe(0);
    expect(result.failed).toBe(0);
    expect(compressImage).toHaveBeenCalledTimes(1);
    expect(mockStorage.upload).toHaveBeenCalledTimes(1);
    const uploadCall = mockStorage.upload.mock.calls[0];
    expect(uploadCall[0]).toMatch(/\.thumb\.jpg$/);
    expect(uploadCall[2]).toEqual({ cacheControl: '31536000', upsert: false });
  });

  it('handles download failures gracefully', async () => {
    const productImages = [
      { url: `${BUCKET_PATH}product1/photo1.jpg` },
    ];
    const categories = [];

    // HEAD returns 404, GET returns 404
    mockFetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'HEAD') {
        return { ok: false, status: 404, clone: () => ({ json: () => Promise.resolve({}) }) };
      }
      return { ok: false, status: 404, blob: async () => new Blob([], { type: 'image/jpeg' }) };
    });

    // Override the mock for this test
    supabase.from.mockImplementation((table) => {
      if (table === 'product_images') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: productImages, error: null })),
        };
      }
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: categories, error: null })),
        };
      }
      return createMockQuery({ data: [], error: null });
    });

    const result = await generateMissingThumbnails();

    expect(result.created).toBe(0);
    expect(result.existed).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.details[0].status).toBe('failed');
    expect(result.details[0].error).toContain('Failed to download');
  });

  it('handles compression failures gracefully', async () => {
    const productImages = [
      { url: `${BUCKET_PATH}product1/photo1.jpg` },
    ];
    const categories = [];

    mockFetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'HEAD') {
        return { ok: false, status: 404, clone: () => ({ json: () => Promise.resolve({}) }) };
      }
      return { ok: true, status: 200, blob: async () => new Blob(['image-data'], { type: 'image/jpeg' }) };
    });

    compressImage.mockRejectedValue(new Error('Compression failed'));

    // Override the mock for this test
    supabase.from.mockImplementation((table) => {
      if (table === 'product_images') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: productImages, error: null })),
        };
      }
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: categories, error: null })),
        };
      }
      return createMockQuery({ data: [], error: null });
    });

    const result = await generateMissingThumbnails();

    expect(result.created).toBe(0);
    expect(result.existed).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.details[0].status).toBe('failed');
    expect(result.details[0].error).toContain('Compression failed');
  });

  it('handles upload failures gracefully', async () => {
    const productImages = [
      { url: `${BUCKET_PATH}product1/photo1.jpg` },
    ];
    const categories = [];

    mockFetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'HEAD') {
        return { ok: false, status: 404, clone: () => ({ json: () => Promise.resolve({}) }) };
      }
      return { ok: true, status: 200, blob: async () => new Blob(['image-data'], { type: 'image/jpeg' }) };
    });

    compressImage.mockResolvedValue(new File(['thumb'], 'photo1.thumb.jpg', { type: 'image/jpeg' }));
    mockStorage.upload.mockRejectedValueOnce(new Error('Upload failed'));

    // Override the mock for this test
    supabase.from.mockImplementation((table) => {
      if (table === 'product_images') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: productImages, error: null })),
        };
      }
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: categories, error: null })),
        };
      }
      return createMockQuery({ data: [], error: null });
    });

    const result = await generateMissingThumbnails();

    expect(result.created).toBe(0);
    expect(result.existed).toBe(0);
    expect(result.failed).toBe(1);
    expect(result.details[0].status).toBe('failed');
    expect(result.details[0].error).toContain('Upload failed');
  });

  it('processes in batches and reports progress', async () => {
    const productImages = Array.from({ length: 12 }, (_, i) => ({
      url: `${BUCKET_PATH}product${i}/photo${i}.jpg`,
    }));
    const categories = [];

    let headCallCount = 0;
    mockFetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'HEAD') {
        headCallCount++;
        return { ok: false, status: 404, clone: () => ({ json: () => Promise.resolve({}) }) };
      }
      return { ok: true, status: 200, blob: async () => new Blob(['image-data'], { type: 'image/jpeg' }) };
    });

    compressImage.mockResolvedValue(new File(['thumb'], 'thumb.jpg', { type: 'image/jpeg' }));

    // Override the mock for this test
    supabase.from.mockImplementation((table) => {
      if (table === 'product_images') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: productImages, error: null })),
        };
      }
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: categories, error: null })),
        };
      }
      return createMockQuery({ data: [], error: null });
    });

    const onProgress = vi.fn();
    const result = await generateMissingThumbnails(onProgress);

    expect(result.created).toBe(12);
    expect(result.existed).toBe(0);
    expect(result.failed).toBe(0);
    // Should have been called 3 times (batches of 5, 5, 2)
    expect(onProgress).toHaveBeenCalledTimes(3);
    const lastProgress = onProgress.mock.calls[onProgress.mock.calls.length - 1][0];
    expect(lastProgress.processed).toBe(12);
    expect(lastProgress.total).toBe(12);
  });

  it('deduplicates URLs from product_images and categories', async () => {
    const sharedUrl = `${BUCKET_PATH}shared/photo.jpg`;
    const productImages = [{ url: sharedUrl }];
    const categories = [{ image_url: sharedUrl }];

    mockFetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'HEAD') {
        return { ok: false, status: 404, clone: () => ({ json: () => Promise.resolve({}) }) };
      }
      return { ok: true, status: 200, blob: async () => new Blob(['image-data'], { type: 'image/jpeg' }) };
    });

    compressImage.mockResolvedValue(new File(['thumb'], 'photo.thumb.jpg', { type: 'image/jpeg' }));

    // Override the mock for this test
    supabase.from.mockImplementation((table) => {
      if (table === 'product_images') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: productImages, error: null })),
        };
      }
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: categories, error: null })),
        };
      }
      return createMockQuery({ data: [], error: null });
    });

    const result = await generateMissingThumbnails();

    expect(result.created).toBe(1);
    expect(compressImage).toHaveBeenCalledTimes(1);
    expect(mockStorage.upload).toHaveBeenCalledTimes(1);
  });

  it('ignores URLs not in the product-images bucket', async () => {
    const productImages = [
      { url: `${BUCKET_PATH}product1/photo1.jpg` },
      { url: 'https://other-bucket.com/photo.jpg' },
      { url: '/local/path.jpg' },
    ];
    const categories = [];

    mockFetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'HEAD') {
        return { ok: false, status: 404, clone: () => ({ json: () => Promise.resolve({}) }) };
      }
      return { ok: true, status: 200, blob: async () => new Blob(['image-data'], { type: 'image/jpeg' }) };
    });

    compressImage.mockResolvedValue(new File(['thumb'], 'photo1.thumb.jpg', { type: 'image/jpeg' }));

    // Override the mock for this test
    supabase.from.mockImplementation((table) => {
      if (table === 'product_images') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: productImages, error: null })),
        };
      }
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: categories, error: null })),
        };
      }
      return createMockQuery({ data: [], error: null });
    });

    const result = await generateMissingThumbnails();

    expect(result.created).toBe(1);
    expect(compressImage).toHaveBeenCalledTimes(1);
  });

  it('ignores URLs that are already thumbnails', async () => {
    const productImages = [
      { url: `${BUCKET_PATH}product1/photo1.thumb.jpg` },
      { url: `${BUCKET_PATH}product2/photo2.jpg` },
    ];
    const categories = [];

    mockFetch.mockImplementation(async (url, options = {}) => {
      if (options.method === 'HEAD') {
        return { ok: false, status: 404, clone: () => ({ json: () => Promise.resolve({}) }) };
      }
      return { ok: true, status: 200, blob: async () => new Blob(['image-data'], { type: 'image/jpeg' }) };
    });

    compressImage.mockResolvedValue(new File(['thumb'], 'photo2.thumb.jpg', { type: 'image/jpeg' }));

    // Override the mock for this test
    supabase.from.mockImplementation((table) => {
      if (table === 'product_images') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: productImages, error: null })),
        };
      }
      if (table === 'categories') {
        return {
          select: vi.fn().mockReturnValue(Promise.resolve({ data: categories, error: null })),
        };
      }
      return createMockQuery({ data: [], error: null });
    });

    const result = await generateMissingThumbnails();

    expect(result.created).toBe(1);
    expect(compressImage).toHaveBeenCalledTimes(1);
  });
});

// --- Admin order details: product photo per item ---

describe('fetchAdminOrderById', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('attaches product_images to each item, picking the primary image first', async () => {
    const order = {
      id: 'order-1',
      order_number: 'TSB-001',
      order_items: [
        { id: 'oi-1', product_id: 'prod-1', product_name: 'Wig A', quantity: 1, subtotal: 100 },
        { id: 'oi-2', product_id: 'prod-2', product_name: 'Wig B', quantity: 2, subtotal: 200 },
      ],
      order_status_history: [],
    };
    const images = [
      { product_id: 'prod-1', url: `${BUCKET_PATH}prod1/secondary.jpg`, is_primary: false, sort_order: 1 },
      { product_id: 'prod-1', url: `${BUCKET_PATH}prod1/primary.jpg`, is_primary: true, sort_order: 0 },
      { product_id: 'prod-2', url: `${BUCKET_PATH}prod2/only.jpg`, is_primary: true, sort_order: 0 },
    ];

    const orderChain = createMockQuery({ data: order, error: null });
    const imagesChain = createMockQuery({ data: images, error: null });
    supabase.from
      .mockReturnValueOnce(orderChain)
      .mockReturnValueOnce(imagesChain);

    const result = await fetchAdminOrderById('order-1');

    expect(supabase.from).toHaveBeenCalledWith('orders');
    expect(supabase.from.mock.calls[1][0]).toBe('product_images');
    expect(result.order_items[0].product_images).toHaveLength(2);
    expect(result.order_items[0].product_images.find((i) => i.is_primary).url).toBe(`${BUCKET_PATH}prod1/primary.jpg`);
    expect(result.order_items[1].product_images).toHaveLength(1);
    expect(result.order_items[1].product_images[0].url).toBe(`${BUCKET_PATH}prod2/only.jpg`);
  });

  it('returns items with empty product_images when a product has no images', async () => {
    const order = {
      id: 'order-2',
      order_number: 'TSB-002',
      order_items: [
        { id: 'oi-3', product_id: 'prod-3', product_name: 'No Photo Wig', quantity: 1, subtotal: 50 },
      ],
      order_status_history: [],
    };

    const orderChain = createMockQuery({ data: order, error: null });
    const imagesChain = createMockQuery({ data: [], error: null });
    supabase.from
      .mockReturnValueOnce(orderChain)
      .mockReturnValueOnce(imagesChain);

    const result = await fetchAdminOrderById('order-2');

    expect(result.order_items[0].product_images).toEqual([]);
  });

  it('does not query product_images and leaves product_images empty for items with null product_id', async () => {
    const order = {
      id: 'order-3',
      order_number: 'TSB-003',
      order_items: [
        { id: 'oi-4', product_id: null, product_name: 'Deleted Product', quantity: 1, subtotal: 30 },
      ],
      order_status_history: [],
    };

    const orderChain = createMockQuery({ data: order, error: null });
    supabase.from.mockReturnValueOnce(orderChain);

    const result = await fetchAdminOrderById('order-3');

    // Only the orders query ran — no second call for product_images.
    expect(supabase.from).toHaveBeenCalledTimes(1);
    expect(result.order_items[0].product_images).toEqual([]);
  });

  it('returns the order unchanged when the images query errors', async () => {
    const order = {
      id: 'order-4',
      order_number: 'TSB-004',
      order_items: [
        { id: 'oi-5', product_id: 'prod-4', product_name: 'Wig C', quantity: 1, subtotal: 75 },
      ],
      order_status_history: [],
    };

    const orderChain = createMockQuery({ data: order, error: null });
    const imagesChain = createMockQuery({ data: null, error: { message: 'permission denied' } });
    supabase.from
      .mockReturnValueOnce(orderChain)
      .mockReturnValueOnce(imagesChain);

    const result = await fetchAdminOrderById('order-4');

    expect(result.order_items[0].product_images).toEqual([]);
    expect(result.order_number).toBe('TSB-004');
  });
});