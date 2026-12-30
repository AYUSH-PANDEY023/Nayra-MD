export class BoundedCache {
  constructor(max, ttlMs, now = Date.now) {
    this.max = max;
    this.ttlMs = ttlMs;
    this.now = now;
    this.entries = new Map();
  }
  get(key) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (entry.expires <= this.now()) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.value;
  }
  set(key, value) {
    this.entries.delete(key);
    if (this.entries.size >= this.max)
      this.entries.delete(this.entries.keys().next().value);
    this.entries.set(key, { value, expires: this.now() + this.ttlMs });
    return value;
  }
  prune() {
    for (const [key, entry] of this.entries)
      if (entry.expires <= this.now()) this.entries.delete(key);
  }
  clear() {
    this.entries.clear();
  }
  del(key) {
    return this.entries.delete(key);
  }
  flushAll() {
    this.clear();
  }
  get size() {
    return this.entries.size;
  }
}
