#!/usr/bin/env node
// scripts/check-vercel.mjs
// Read-only check: lists last 3 production deployments (ID, state, created time)
// Usage: node scripts/check-vercel.mjs
// Requires VERCEL_TOKEN, VERCEL_PROJECT_ID, VERCEL_ORG_ID in environment

import 'dotenv/config';

const VERCEL_TOKEN = process.env.VERCEL_TOKEN;
const VERCEL_PROJECT_ID = process.env.VERCEL_PROJECT_ID;
const VERCEL_ORG_ID = process.env.VERCEL_ORG_ID;

if (!VERCEL_TOKEN || !VERCEL_PROJECT_ID) {
  console.error('Error: VERCEL_TOKEN and VERCEL_PROJECT_ID must be set in environment');
  process.exit(1);
}

const baseUrl = 'https://api.vercel.com';
const headers = {
  Authorization: `Bearer ${VERCEL_TOKEN}`,
  'Content-Type': 'application/json',
};

const queryParams = new URLSearchParams();
if (VERCEL_ORG_ID) queryParams.set('teamId', VERCEL_ORG_ID);
queryParams.set('target', 'production');
queryParams.set('state', 'READY');
queryParams.set('limit', '3');

const url = `${baseUrl}/v6/deployments?${queryParams.toString()}`;

try {
  const res = await fetch(url, { headers });
  if (!res.ok) {
    const text = await res.text();
    console.error(`Failed to list deployments: ${res.status} ${text}`);
    process.exit(1);
  }

  const data = await res.json();
  const deployments = data.deployments || [];

  if (deployments.length === 0) {
    console.log('No production deployments found');
    process.exit(0);
  }

  console.log('Last 3 production deployments:');
  console.log('---');
  deployments.forEach((d, i) => {
    const created = new Date(d.createdAt).toISOString();
    console.log(`${i + 1}. ${d.uid} | ${d.readyState} | ${created}`);
  });
} catch (err) {
  console.error('Error:', err.message);
  process.exit(1);
}