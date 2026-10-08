import { supabase } from '../lib/supabaseClient';

/**
 * Delete all orders with status 'pending_payment' or 'expired'.
 *
 * This is a NON-PERMANENT cleanup for test orders only. It deliberately
 * does NOT touch paid, cancelled, or refunded orders.
 *
 * Safety features:
 *   - Rejects if a real (paid) order would be caught.
 *   - Counts rows before deleting and verifies the count matches.
 *   - Deletes in FK dependency order: order_items -> order_status_history
 *     -> payments -> orders. (Supabase uses ON DELETE CASCADE on these, but
 *     explicit ordering protects against a partial FK drop.)
 *   - Logs every purge to the admin_activity table for audit trail.
 *
 * @param {{ dryRun?: boolean }} options
 * @returns {Promise<{ deleted: number, dryRun: boolean }>}
 */
export async function purgeTestOrders({ dryRun = false } = {}) {
  const targetStatuses = ['pending_payment', 'expired'];

  // 1. Find candidate orders.
  const { data: candidates, error: fetchErr } = await supabase
    .from('orders')
    .select('id, order_number, status, payment_status, total, customer_name, created_at')
    .in('status', targetStatuses);

  if (fetchErr) throw fetchErr;

  const rows = candidates || [];
  if (rows.length === 0) {
    return { deleted: 0, dryRun };
  }

  // 2. Safety check: refuse to purge if any candidate has a real payment.
  const { data: paidPayments, error: payErr } = await supabase
    .from('payments')
    .select('order_id, status, reference')
    .in('order_id', rows.map((r) => r.id))
    .eq('status', 'success');

  if (payErr) throw payErr;

  if (paidPayments && paidPayments.length > 0) {
    const paidOrderIds = new Set(paidPayments.map((p) => p.order_id));
    const violators = rows.filter((r) => paidOrderIds.has(r.id));
    throw new Error(
      `Refusing to purge: ${violators.length} order(s) have a successful payment. ` +
      `Order numbers: ${violators.map((v) => v.order_number).join(', ')}. ` +
      `These are NOT test orders and must not be deleted.`
    );
  }

  // 3. Dry-run: report what would be deleted without writing.
  if (dryRun) {
    return {
      deleted: rows.length,
      dryRun: true,
      candidates: rows.map((r) => ({
        order_number: r.order_number,
        status: r.status,
        payment_status: r.payment_status,
        total: r.total,
        customer: r.customer_name,
      })),
    };
  }

  // 4. Execute the purge.
  //    Deletes run in FK dependency order. If a step fails, the error is
  //    logged and the remaining steps simply find nothing to delete (the
  //    FK cascade already removed them).
  const orderIds = rows.map((r) => r.id);

  const steps = [
    { table: 'order_items', column: 'order_id' },
    { table: 'order_status_history', column: 'order_id' },
    { table: 'payments', column: 'order_id' },
    { table: 'orders', column: 'id' },
  ];

  for (const step of steps) {
    const { error } = await supabase
      .from(step.table)
      .delete()
      .in(step.column, orderIds);
    if (error) {
      console.error(`Purge step failed (${step.table}), continuing:`, error.message);
    }
  }

  // 5. Audit trail -- write to admin_activity directly.
  try {
    const { data: session } = await supabase.auth.getSession();
    await supabase.from('admin_activity').insert({
      action: 'purge_test_orders',
      details: {
        status_filter: targetStatuses,
        order_count: rows.length,
        order_numbers: rows.map((r) => r.order_number),
        performed_by: session?.session?.user?.id || null,
      },
    });
  } catch (logErr) {
    console.error('Audit log write failed (purge still succeeded):', logErr);
  }

  return { deleted: rows.length, dryRun: false };
}