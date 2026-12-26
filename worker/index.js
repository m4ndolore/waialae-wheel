const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Edit-Key, Authorization',
};

const ROUND_TTL = 365 * 24 * 60 * 60; // one year, reset on every update
const MAX_ROUND_BYTES = 64 * 1024;
const ROUND_ID = /^[a-z2-7]{8}$/;
const MIN_KEY_LENGTH = 16;

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);

    // ── Round links ───────────────────────────────────────────────
    const linkMatch = url.pathname.match(/^\/r\/([^/]+)$/);
    if (linkMatch) {
      const id = linkMatch[1];
      if (!ROUND_ID.test(id)) return json({ error: 'Not found' }, 404);
      if (request.method === 'PUT') return putRound(request, env, id);
      if (request.method === 'GET') return getRound(env, id);
    }

    // GET /round/:code — old Go Live codes, read-only until they expire
    const legacyMatch = url.pathname.match(/^\/round\/([A-Za-z0-9_-]+)$/);
    if (request.method === 'GET' && legacyMatch) {
      const data = await env.ROUNDS.get(legacyMatch[1].toUpperCase());
      if (!data) return json({ error: 'Round not found' }, 404);
      return new Response(data, {
        headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
      });
    }

    // ── Feedback ──────────────────────────────────────────────────

    if (request.method === 'POST' && url.pathname === '/feedback') {
      try {
        const body = await request.json();
        const { type, message, roundId, round, marks } = body;

        if (!type || !message || !message.trim()) {
          return json({ error: 'type and message required' }, 400);
        }
        if (roundId !== undefined && roundId !== null && !ROUND_ID.test(roundId)) {
          return json({ error: 'Invalid roundId' }, 400);
        }
        const hasRound = round !== undefined && round !== null;
        if (hasRound && (typeof round !== 'object' || !Array.isArray(round.scores))) {
          return json({ error: 'Invalid round' }, 400);
        }
        if (hasRound && JSON.stringify(round).length > MAX_ROUND_BYTES) {
          return json({ error: 'Round too large' }, 413);
        }

        const id = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        const entry = {
          id,
          type,
          message: message.trim(),
          roundId: roundId || null,
          round: hasRound ? round : null,
          marks: Array.isArray(marks) ? marks : null,
          timestamp: new Date().toISOString(),
          userAgent: request.headers.get('user-agent') || '',
        };

        await env.FEEDBACK.put(id, JSON.stringify(entry));
        return json({ ok: true, id });
      } catch (e) {
        return json({ error: 'Invalid request' }, 400);
      }
    }

    // GET /feedback — admin only; closed when ADMIN_TOKEN is not set
    if (request.method === 'GET' && url.pathname === '/feedback') {
      const auth = request.headers.get('Authorization') || '';
      if (!env.ADMIN_TOKEN || !safeEqual(auth, `Bearer ${env.ADMIN_TOKEN}`)) {
        return json({ error: 'Unauthorized' }, 401);
      }
      const list = await env.FEEDBACK.list();
      const entries = await Promise.all(
        list.keys.map(async (key) => {
          const val = await env.FEEDBACK.get(key.name);
          return val ? JSON.parse(val) : null;
        })
      );
      return json(entries.filter(Boolean).sort((a, b) => b.timestamp.localeCompare(a.timestamp)));
    }

    return json({ error: 'Not found' }, 404);
  },
};

// PUT /r/:id — the first write claims the id; later writes need the same edit key.
async function putRound(request, env, id) {
  const key = request.headers.get('X-Edit-Key') || '';
  if (key.length < MIN_KEY_LENGTH) return json({ error: 'Edit key required' }, 400);

  const body = await request.text();
  if (body.length > MAX_ROUND_BYTES) return json({ error: 'Round too large' }, 413);

  let snapshot;
  try { snapshot = JSON.parse(body); } catch (_) { return json({ error: 'Invalid JSON' }, 400); }
  if (!snapshot || !Array.isArray(snapshot.players) || !Array.isArray(snapshot.scores)) {
    return json({ error: 'Invalid round' }, 400);
  }
  if (snapshot.id !== undefined && snapshot.id !== id) {
    return json({ error: 'Round id does not match link' }, 400);
  }

  const keyHash = await sha256(key);
  const existing = await env.ROUNDS.get(`r:${id}`);
  if (existing) {
    const prev = JSON.parse(existing);
    if (!safeEqual(prev.keyHash, keyHash)) return json({ error: 'Round belongs to another phone' }, 403);
  }

  const updatedAt = new Date().toISOString();
  await env.ROUNDS.put(`r:${id}`, JSON.stringify({ keyHash, updatedAt, snapshot }), { expirationTtl: ROUND_TTL });
  return json({ ok: true, id, updatedAt });
}

async function getRound(env, id) {
  const stored = await env.ROUNDS.get(`r:${id}`);
  if (!stored) return json({ error: 'Round not found' }, 404);
  const { snapshot, updatedAt } = JSON.parse(stored);
  return json({ ...snapshot, updatedAt });
}

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Length-checked, constant-time string comparison.
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}
