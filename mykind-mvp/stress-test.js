#!/usr/bin/env node
/*
 * MyKind MVP — zero-dependency load / stress test.
 * Exercises the real sign-up + login + create-act + read paths concurrently.
 *
 * Usage:  node stress-test.js [concurrency] [seconds]
 *   e.g.  node stress-test.js 25 10      (25 workers for 10 seconds)
 * The server must already be running:  node server.js
 */
'use strict';
const http = require('http');
const HOST = process.env.HOST || 'localhost';
const PORT = process.env.PORT || 4000;
const C = parseInt(process.argv[2] || '25', 10);
const DUR = parseInt(process.argv[3] || '10', 10);

function req(method, path, body, headers) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const t = Date.now();
    const r = http.request({ host: HOST, port: PORT, method, path,
      headers: { 'Content-Type': 'application/json', ...(headers || {}) } }, (resp) => {
      let s = ''; resp.on('data', d => s += d);
      resp.on('end', () => resolve({ status: resp.statusCode, ms: Date.now() - t, body: s }));
    });
    r.on('error', () => resolve({ status: 0, ms: Date.now() - t, body: '' }));
    if (data) r.write(data); r.end();
  });
}

const lat = []; let ok = 0, err = 0, done = false, counter = 0;
function track(r) { lat.push(r.ms); if (r.status >= 200 && r.status < 400) ok++; else err++; return r; }
function pct(arr, p) { const a = arr.slice().sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * p / 100))] || 0; }

async function worker(id) {
  while (!done) {
    const n = ++counter;
    const email = `stress_${id}_${n}_${Date.now()}@demo.mykind`;
    // sign up
    const su = track(await req('POST', '/api/signup', { name: 'Stress ' + n, email, role: 'member', consent: true }));
    if (su.status !== 200) continue;
    let uid; try { uid = JSON.parse(su.body).user.id; } catch (e) { continue; }
    const H = { 'X-User-Id': uid };
    // login (re-auth path)
    track(await req('POST', '/api/login', { email }));
    // create an act
    track(await req('POST', '/api/acts', { title: 'Stress act ' + n, description: 'helped a neighbor' }, H));
    // representative reads
    track(await req('GET', '/api/me', null, H));
    track(await req('GET', '/api/acts/mine', null, H));
    track(await req('GET', '/api/leaderboard', null, H));
    track(await req('GET', '/api/feed', null, H));
  }
}

(async () => {
  const ping = await req('GET', '/api/config');
  if (ping.status !== 200) { console.error(`\nServer not reachable at http://${HOST}:${PORT}\nStart it first:  node server.js\n`); process.exit(1); }
  console.log(`\nStress test: ${C} concurrent workers for ${DUR}s -> http://${HOST}:${PORT}`);
  console.log('(each loop = signup + login + create act + 4 reads)\n');
  const start = Date.now();
  setTimeout(() => { done = true; }, DUR * 1000);
  await Promise.all(Array.from({ length: C }, (_, i) => worker(i + 1)));
  const secs = (Date.now() - start) / 1000, total = ok + err;
  console.log('------------- results -------------');
  console.log('requests   :', total, '| ok:', ok, '| errors:', err);
  console.log('throughput :', (total / secs).toFixed(0), 'req/s  over', secs.toFixed(1) + 's');
  console.log('latency ms : p50', pct(lat, 50), '| p95', pct(lat, 95), '| p99', pct(lat, 99), '| max', Math.max(...lat));
  console.log('-----------------------------------');
  console.log('Tip: reset the demo data afterwards with  node server.js --seed-demo\n');
  process.exit(0);
})();
