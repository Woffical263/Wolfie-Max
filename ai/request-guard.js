const USER_COOLDOWN_MS = 3000;
const SERVER_WINDOW_MS = 60_000;
const SERVER_LIMIT = 18;

const userLastAccepted = new Map();
const serverAccepted = new Map();
const queues = new Map();

function runGuardedAIRequest({ guildId, userId, prompt, task }) {
  const text = String(prompt || "").trim();
  if (text.length === 1) return Promise.resolve({ blocked: true, reason: "too_short" });
  const now = Date.now();
  const scope = guildId ? String(guildId) : "dm:" + String(userId);
  const userKey = scope + ":" + String(userId);
  const last = userLastAccepted.get(userKey) || 0;
  if (now - last < USER_COOLDOWN_MS) {
    return Promise.resolve({ blocked: true, reason: "user_cooldown", retryAfterMs: USER_COOLDOWN_MS - (now - last) });
  }

  if (guildId) {
    const timestamps = (serverAccepted.get(scope) || []).filter(at => now - at < SERVER_WINDOW_MS);
    if (timestamps.length >= SERVER_LIMIT) {
      return Promise.resolve({ blocked: true, reason: "server_limit", retryAfterMs: SERVER_WINDOW_MS - (now - timestamps[0]) });
    }
    timestamps.push(now);
    serverAccepted.set(scope, timestamps);
  }

  userLastAccepted.set(userKey, now);
  const previous = queues.get(scope) || Promise.resolve();
  const current = previous.catch(() => {}).then(task);
  queues.set(scope, current);
  current.finally(() => {
    if (queues.get(scope) === current) queues.delete(scope);
  }).catch(() => {});
  return current.then(value => ({ value }), error => { throw error; });
}

module.exports = { runGuardedAIRequest };
