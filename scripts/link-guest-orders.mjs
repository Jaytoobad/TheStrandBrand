#!/usr/bin/env node
// ============================================================================
// DRY-RUN SCRIPT: Link guest orders to customer profiles
// ============================================================================
// This script finds guest orders (user_id = NULL) that have a customer_email
// matching a registered customer profile, and shows what would be linked.
// It does NOT execute any updates - it only reports.
// ============================================================================

import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

// Load environment variables
dotenv.config({ path: '.env' });

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('ERROR: Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY');
  console.error('Make sure .env file has these values');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

async function dryRunLinkGuestOrders() {
  console.log('🔍 Scanning for guest orders that can be linked to customer profiles...\n');

  // 1. Get all guest orders (user_id = NULL) that have a customer_email
  const { data: guestOrders, error: ordersError } = await supabase
    .from('orders')
    .select('id, order_number, customer_email, customer_name, user_id, created_at, payment_status, total')
    .is('user_id', null)
    .not('customer_email', 'is', null);

  if (ordersError) {
    console.error('❌ Error fetching guest orders:', ordersError.message);
    return;
  }

  if (!guestOrders || guestOrders.length === 0) {
    console.log('✅ No guest orders found with customer_email');
    return;
  }

  console.log(`Found ${guestOrders.length} guest order(s) with customer_email:\n`);

  // 2. Get all customer profiles
  const { data: profiles, error: profilesError } = await supabase
    .from('profiles')
    .select('id, email, first_name, last_name, role, created_at')
    .eq('role', 'customer');

  if (profilesError) {
    console.error('❌ Error fetching profiles:', profilesError.message);
    return;
  }

  // Create a map of email -> profile for quick lookup
  const profileByEmail = new Map();
  for (const profile of profiles || []) {
    if (profile.email) {
      profileByEmail.set(profile.email.toLowerCase().trim(), profile);
    }
  }

  // 3. Match guest orders to profiles by email
  const matches = [];
  const noMatch = [];

  for (const order of guestOrders) {
    const email = order.customer_email.toLowerCase().trim();
    const profile = profileByEmail.get(email);

    if (profile) {
      matches.push({
        order: {
          id: order.id,
          order_number: order.order_number,
          customer_email: order.customer_email,
          customer_name: order.customer_name,
          created_at: order.created_at,
          payment_status: order.payment_status,
          total: order.total,
        },
        profile: {
          id: profile.id,
          email: profile.email,
          first_name: profile.first_name,
          last_name: profile.last_name,
          created_at: profile.created_at,
        },
      });
    } else {
      noMatch.push(order);
    }
  }

  // 4. Report matches
  if (matches.length > 0) {
    console.log(`✅ ${matches.length} guest order(s) can be linked to customer profiles:\n`);
    
    for (const match of matches) {
      console.log(`  Order: ${match.order.order_number}`);
      console.log(`    Email: ${match.order.customer_email}`);
      console.log(`    Name: ${match.order.customer_name}`);
      console.log(`    Created: ${new Date(match.order.created_at).toLocaleString()}`);
      console.log(`    Payment: ${match.order.payment_status}`);
      console.log(`    Total: GH₵${Number(match.order.total).toFixed(2)}`);
      console.log(`  → Profile: ${match.profile.first_name} ${match.profile.last_name} (${match.profile.email})`);
      console.log(`    Profile ID: ${match.profile.id}`);
      console.log(`    Profile created: ${new Date(match.profile.created_at).toLocaleString()}`);
      console.log('');
    }

    // Show summary of what would be updated
    const paidMatches = matches.filter(m => m.order.payment_status === 'paid');
    console.log(`📊 Summary:`);
    console.log(`  Total matchable orders: ${matches.length}`);
    console.log(`  Paid orders: ${paidMatches.length}`);
    console.log(`  Pending/failed orders: ${matches.length - paidMatches.length}`);
    console.log(`\n💡 To execute these links, run with --execute flag (not implemented in dry-run)`);
  } else {
    console.log('❌ No guest orders match existing customer profiles by email');
  }

  // 5. Report orders with no matching profile
  if (noMatch.length > 0) {
    console.log(`\n⚠️ ${noMatch.length} guest order(s) have no matching customer profile:`);
    for (const order of noMatch) {
      console.log(`  - ${order.order_number}: ${order.customer_email} (${order.payment_status})`);
    }
    console.log('\n💡 These customers have not signed up yet.');
  }

  // 6. Show all customer profiles for reference
  console.log(`\n📋 Total customer profiles in database: ${profiles?.length || 0}`);
}

async function main() {
  console.log('╔══════════════════════════════════════════════════════════════════╗');
  console.log('║  DRY-RUN: Link Guest Orders to Customer Profiles                ║');
  console.log('║  This script only REPORTS - it does NOT modify any data         ║');
  console.log('╚══════════════════════════════════════════════════════════════════╝\n');

  await dryRunLinkGuestOrders();

  console.log('\n✅ Dry-run complete. No changes were made.');
}

main().catch(err => {
  console.error('❌ Script failed:', err);
  process.exit(1);
});