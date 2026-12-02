/**
 * The Countdown: one shared number, 35 down to 0, backed by Workers KV.
 *
 * GET  /api/countdown  -> { ok:true, left:N, total:35 }
 * POST /api/countdown  -> { ok:true, left:N, total:35 }
 *        body {op:"tick", by:N}  count N off (default 1, floors at 0)
 *        body {op:"set", left:N} put the number back where it belongs
 *
 * It reuses the SCORES namespace rather than asking for a second binding —
 * one key, its own prefix. Without the binding the endpoint reports
 * "countdown-unconfigured" and the page falls back to counting on the device.
 *
 * Ticks arrive batched (see countdown.html) because KV allows roughly one
 * write per second to a single key, and tapping is faster than that.
 */

const TOTAL = 35;
const KEY = "countdown:mayo";

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

const clamp = n => Math.min(TOTAL, Math.max(0, n));

async function read(env) {
  const raw = await env.SCORES.get(KEY);
  const n = parseInt(raw, 10);
  return Number.isInteger(n) ? clamp(n) : TOTAL;   // never written yet = untouched
}

export async function onRequestGet({ env }) {
  if (!env.SCORES) return json({ ok: false, error: "countdown-unconfigured" }, 503);
  return json({ ok: true, left: await read(env), total: TOTAL });
}

export async function onRequestPost({ request, env }) {
  if (!env.SCORES) return json({ ok: false, error: "countdown-unconfigured" }, 503);

  let body;
  try { body = await request.json(); }
  catch { return json({ ok: false, error: "bad-json" }, 400); }

  const op = body && body.op;
  let next;

  if (op === "tick") {
    const by = body.by === undefined ? 1 : Number(body.by);
    if (!Number.isInteger(by) || by < 1 || by > TOTAL) {
      return json({ ok: false, error: "bad-amount" }, 400);
    }
    next = clamp(await read(env) - by);
  } else if (op === "set") {
    const left = Number(body.left);
    if (!Number.isInteger(left) || left < 0 || left > TOTAL) {
      return json({ ok: false, error: "bad-value" }, 400);
    }
    next = left;
  } else {
    return json({ ok: false, error: "unknown-op" }, 400);
  }

  await env.SCORES.put(KEY, String(next));
  return json({ ok: true, left: next, total: TOTAL });
}
