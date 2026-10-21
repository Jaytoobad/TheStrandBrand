// site-agent/drill/failing-site.mjs
// Tiny HTTP server used by the "Verify Agent Fix Loop" drill.
//
// It serves 500 for "/" and 200 for everything else, so exactly ONE of the
// agent's health checks fails. That produces a single incident (trigger
// "home") instead of five, which keeps the drill to one branch and one pull
// request. It binds to 127.0.0.1 only and touches nothing outside the
// machine it runs on.

import http from 'http';

const port = Number(process.env.DRILL_PORT || 8099);

const server = http.createServer((req, res) => {
  const path = (req.url || '/').split('?')[0];

  if (path === '/' || path === '') {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('drill: simulated outage on the home page');
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('drill: ok');
});

server.listen(port, '127.0.0.1', () => {
  console.log(`drill stub listening on http://127.0.0.1:${port} (home page fails, everything else works)`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
