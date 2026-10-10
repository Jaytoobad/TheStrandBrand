import { createEmailSender } from '../site-agent/lib/email-sender.js';
import { createSmsAdapter } from '../site-agent/lib/sms-adapter.js';
import dotenv from 'dotenv';

dotenv.config();

function maskPhone(phone) {
  if (!phone || phone.length < 4) return 'invalid';
  return phone.slice(0, 4) + '****' + phone.slice(-4);
}

function buildConfig() {
  return {
    email: {
      provider: 'brevo',
      apiKey: process.env.BREVO_AGENT_API_KEY || '',
      fromEmail: process.env.EMAIL_FROM || '',
      fromName: process.env.EMAIL_FROM_NAME || 'StrandBrand Alerts',
      adminEmails: process.env.ADMIN_EMAILS ? process.env.ADMIN_EMAILS.split(',').map(e => e.trim()).filter(Boolean) : [],
      dryRun: process.env.EMAIL_DRY_RUN === 'true',
    },
    sms: {
      provider: process.env.SMS_PROVIDER || 'sasusync',
      apiKey: process.env.SASUSYNC_API_KEY || '',
      senderId: process.env.SASUSYNC_SENDER_ID || 'StrandBrand',
      baseUrl: 'https://sms.sasusync.com/api/v1',
      adminPhone: process.env.ADMIN_PHONE || '',
      alternateAdminPhone: process.env.ALTERNATE_ADMIN_PHONE || '',
      customerSmsDelayMinutes: parseInt(process.env.CUSTOMER_SMS_DELAY_MINUTES || '5', 10),
      maxRecipientsPerIncident: parseInt(process.env.MAX_SMS_RECIPIENTS_PER_INCIDENT || '100', 10),
      dailySmsCap: parseInt(process.env.DAILY_SMS_CAP || '500', 10),
      customerOrderWindowDays: parseInt(process.env.CUSTOMER_ORDER_WINDOW_DAYS || '30', 10),
      lowBalanceThreshold: parseInt(process.env.SMS_LOW_BALANCE_THRESHOLD || '50', 10),
    },
  };
}

async function main() {
  const required = [
    'BREVO_AGENT_API_KEY',
    'EMAIL_FROM',
    'ADMIN_EMAILS',
    'SASUSYNC_API_KEY',
    'SASUSYNC_SENDER_ID',
    'ADMIN_PHONE',
    'ALTERNATE_ADMIN_PHONE',
  ];

  console.log('=== Environment check ===');
  for (const name of required) {
    const value = process.env[name];
    console.log(`${name}: ${value ? 'SET' : 'MISSING'}`);
  }

  const missing = required.filter(n => !process.env[n]);
  if (missing.length > 0) {
    console.log('\nMissing variables. Add these to .env:');
    for (const name of missing) {
      console.log(`${name}=`);
    }
    process.exit(1);
  }

  // Check for NUL bytes
  const fs = await import('node:fs');
  const envContent = fs.readFileSync('.env', 'utf8');
  if (envContent.includes('\0')) {
    console.log('ERROR: .env contains NUL bytes');
    process.exit(1);
  }

  const CONFIG = buildConfig();

  console.log('\n=== Running tests ===');

  // Test Email
  console.log('\n--- Email ---');
  try {
    const emailSender = createEmailSender(CONFIG);
    const emailResult = await emailSender.send({
      to: CONFIG.email.adminEmails,
      subject: 'TheStrandBrand agent test',
      body: 'TheStrandBrand agent test. Please ignore.'
    });
    console.log(`Email: ${emailResult.success ? 'success' : 'failure'}`);
    if (emailResult.messageId) console.log(`  messageId: ${emailResult.messageId}`);
    if (emailResult.error) console.log(`  error: ${emailResult.error}`);
  } catch (e) {
    console.log(`Email: failure - ${e.message}`);
  }

  // Test SMS
  console.log('\n--- SMS ---');
  const smsConfig = { ...CONFIG, sms: { ...CONFIG.sms, dryRun: false, debug: true } };
  const sms = createSmsAdapter(smsConfig);

  const testMessage = 'TheStrandBrand agent test. Please ignore.';
  const adminPhone = CONFIG.sms.adminPhone;

  if (!adminPhone) {
    console.log('SMS (admin): skipped - no phone configured');
  } else {
    try {
      const result = await sms.send({ to: adminPhone, message: testMessage, metadata: { test: true } });
      console.log(`SMS (admin): ${result.success ? 'success' : 'failure'}`);
      if (result.jobId) console.log(`  job_id: ${result.jobId}`);
      if (result.balanceRemaining !== undefined) console.log(`  balance: ${result.balanceRemaining}`);
      if (result.status) console.log(`  status: ${result.status}`);
      if (result.error) console.log(`  error: ${result.error}`);
      console.log(`  to: ${maskPhone(adminPhone)}`);
    } catch (e) {
      console.log(`SMS (admin): failure - ${e.message}`);
      console.log(`  to: ${maskPhone(adminPhone)}`);
    }
  }
}

main().catch(e => {
  console.error('Fatal:', e.message);
  process.exit(1);
});