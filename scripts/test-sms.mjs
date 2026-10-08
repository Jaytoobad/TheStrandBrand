const apiKey = Deno.env.get('SASUSYNC_API_KEY');
const sender = Deno.env.get('SASUSYNC_SENDER_ID');
console.log('API key present:', !!apiKey);
console.log('Sender present:', !!sender);

const response = await fetch('https://sms.sasusync.com/api/v1/send', {
  method: 'POST',
  headers: { 'X-API-Key': apiKey, 'Content-Type': 'application/json' },
  body: JSON.stringify({ sender, message: 'Test SMS from TheStrandBrand', recipients: ['+233541988028'] }),
});
console.log('Status:', response.status);
console.log('Body:', await response.text());