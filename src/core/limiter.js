export class RateLimiter {
  constructor({ maxKeys = 10_000, now = Date.now } = {}) {
    this.entries = new Map();
    this.maxKeys = maxKeys;
    this.now = now;
  }
  take(key, limit, windowMs) {
    const now = this.now();
    let entry = this.entries.get(key);
    if (entry && entry.expires <= now) {
      this.entries.delete(key);
      entry = undefined;
    }
    if (!entry) {
      if (this.entries.size >= this.maxKeys) this.prune();
      if (this.entries.size >= this.maxKeys) return false;
      entry = { count: 0, expires: now + windowMs };
      this.entries.set(key, entry);
    }
    if (entry.count >= limit) return false;
    entry.count++;
    return true;
  }
  retryAfter(key, limit) {
    const entry = this.entries.get(key);
    return entry?.count >= limit ? Math.max(0, entry.expires - this.now()) : 0;
  }
  prune() {
    const now = this.now();
    for (const [key, entry] of this.entries)
      if (entry.expires <= now) this.entries.delete(key);
  }
  clear() {
    this.entries.clear();
  }
}
