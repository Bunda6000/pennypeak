// Boots the built API (apps/api/dist) and checks it really answers, the way a deploy would run it.
// Catches what unit tests cannot: a module that fails to load at start-up (for example a wrong
// import of a library), missing wiring, or a broken database connection.
// Usage (after `pnpm build`): DATABASE_URL=... JWT_SECRET=... node scripts/smoke-api.mjs
import { spawn } from 'node:child_process';

const port = process.env.SMOKE_PORT ?? '3999';
const base = `http://localhost:${port}/api/v1`;
const child = spawn('node', ['apps/api/dist/main.js'], {
  env: { ...process.env, PORT: port, DISABLE_REQUEST_RATE_LIMIT: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let output = '';
child.stdout.on('data', (chunk) => (output += chunk));
child.stderr.on('data', (chunk) => (output += chunk));
let exited = false;
child.on('exit', (code) => {
  exited = true;
  if (code) output += `\n[process exited with code ${code}]`;
});

const fail = (message) => {
  console.error(`SMOKE TEST FAILED: ${message}\n--- API output ---\n${output.slice(-3000)}`);
  child.kill();
  process.exit(1);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForHealth() {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (exited) fail('the API stopped while starting');
    try {
      const response = await fetch(`${base}/health`);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  fail('the API did not answer /health within 30 seconds');
}

await waitForHealth();
console.log('health: ok');

// A real round trip through the database: sign up, then read the profile back.
const email = `smoke-${Date.now()}@example.com`;
const signup = await fetch(`${base}/auth/register`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ email, password: 'smoke-test-password-1', currency: 'EUR' }),
});
if (!signup.ok) fail(`sign-up answered ${signup.status}: ${await signup.text()}`);
const session = await signup.json();
const token = session.accessToken ?? session.token;
if (!token) fail(`sign-up gave no token: ${JSON.stringify(Object.keys(session))}`);
const goals = await fetch(`${base}/goals`, { headers: { authorization: `Bearer ${token}` } });
if (!goals.ok) fail(`reading goals answered ${goals.status}`);
console.log('sign-up and an authenticated read: ok');

child.kill();
process.exit(0);
