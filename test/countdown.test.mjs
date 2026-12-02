/**
 * Tests for the shared countdown API. Loads the source by hand for the same
 * reason the other tests do: the repo deliberately has no package.json.
 */
import { readFile } from 'node:fs/promises';

const src = await readFile(new URL('../src/countdown.js', import.meta.url), 'utf8');
const { onRequestGet, onRequestPost } =
  await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));

const makeKV = () => { const m = new Map();
  return { get: async k => m.has(k) ? m.get(k) : null, put: async (k,v) => { m.set(k,v); } }; };

const GET  = env => onRequestGet({ request: new Request('https://x/api/countdown'), env });
const POST = (env, body) => onRequestPost({
  request: new Request('https://x/api/countdown', {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), env });

let pass = 0, fail = 0;
const check = (label, cond, extra = '') => {
  if (cond) { pass++; console.log(`  ok   ${label}`); }
  else { fail++; console.log(`  FAIL ${label} ${extra}`); }
};

console.log('\n— unconfigured (no KV bound) —');
{
  const env = {};
  const g = await GET(env);
  check('GET reports unconfigured, not a crash',
    g.status === 503 && (await g.json()).error === 'countdown-unconfigured');
  const p = await POST(env, { op: 'tick' });
  check('POST reports unconfigured',
    p.status === 503 && (await p.json()).error === 'countdown-unconfigured');
}

console.log('\n— a countdown nobody has touched —');
{
  const env = { SCORES: makeKV() };
  const j = await (await GET(env)).json();
  check('starts at the full 35', j.ok === true && j.left === 35 && j.total === 35);
}

console.log('\n— counting off —');
{
  const env = { SCORES: makeKV() };
  check('one tick takes one off', (await (await POST(env, { op: 'tick' })).json()).left === 34);
  check('a batch takes them all off at once',
    (await (await POST(env, { op: 'tick', by: 4 })).json()).left === 30);
  check('the number persists to the next GET', (await (await GET(env)).json()).left === 30);

  await POST(env, { op: 'tick', by: 30 });
  const z = await (await GET(env)).json();
  check('it floors at zero rather than going negative', z.left === 0);
  check('ticking past zero stays at zero',
    (await (await POST(env, { op: 'tick', by: 5 })).json()).left === 0);
}

console.log('\n— putting the number back —');
{
  const env = { SCORES: makeKV() };
  await POST(env, { op: 'tick', by: 10 });
  check('set moves it to an exact value', (await (await POST(env, { op: 'set', left: 35 })).json()).left === 35);
  check('set survives the next GET', (await (await GET(env)).json()).left === 35);
}

console.log('\n— bad input —');
{
  const env = { SCORES: makeKV() };
  check('malformed JSON rejected', (await POST(env, '{oops')).status === 400);
  check('unknown op rejected', (await POST(env, { op: 'explode' })).status === 400);
  check('missing op rejected', (await POST(env, {})).status === 400);
  check('zero tick rejected', (await POST(env, { op: 'tick', by: 0 })).status === 400);
  check('negative tick rejected', (await POST(env, { op: 'tick', by: -3 })).status === 400);
  check('oversized tick rejected', (await POST(env, { op: 'tick', by: 99 })).status === 400);
  check('fractional tick rejected', (await POST(env, { op: 'tick', by: 1.5 })).status === 400);
  check('set above the total rejected', (await POST(env, { op: 'set', left: 36 })).status === 400);
  check('set below zero rejected', (await POST(env, { op: 'set', left: -1 })).status === 400);
  check('nothing bad was written', (await (await GET(env)).json()).left === 35);
}

console.log('\n— a junk value already in KV —');
{
  const kv = makeKV();
  await kv.put('countdown:mayo', 'banana');
  const j = await (await GET({ SCORES: kv })).json();
  check('unreadable storage reads as untouched', j.left === 35);
}

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
