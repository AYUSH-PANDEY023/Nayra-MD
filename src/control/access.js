import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { sealedStore } from "../storage/crypto.js";

export const permissions = Object.freeze({
  owner: [
    "read",
    "logs",
    "lifecycle",
    "pair",
    "moderate",
    "groups",
    "environment",
    "accounts",
    "roles",
    "logout",
    "sessions",
  ],
  operator: ["read", "logs", "lifecycle", "pair", "groups"],
  moderator: ["read", "logs", "moderate", "groups"],
  viewer: ["read", "logs"],
});
export const httpError = (status, message) =>
  Object.assign(new Error(message), { status });
const hash = (value) => createHash("sha256").update(value).digest();
const equal = (left, right) => timingSafeEqual(hash(left), hash(right));

export class Access {
  constructor(store, config, now = Date.now) {
    this.db = sealedStore(store, config, "control:access");
    this.config = config;
    this.now = now;
    this.browsers = new Map();
    this.accounts = [];
  }
  async load() {
    const stored = (await this.db.get("accounts")) ?? [];
    if (!Array.isArray(stored)) throw new Error("Invalid saved access grants");
    const active = new Set(this.config.sessions);
    let changed = false;
    const accounts = stored.map((account) => {
      if (!Array.isArray(account?.sessions)) return account;
      const sessions = account.sessions.filter((id) => active.has(id));
      if (sessions.length === account.sessions.length) return account;
      changed = true;
      if (!sessions.length) return { ...account, sessions: [], revoked: true };
      return { ...account, sessions };
    });
    if (changed) await this.db.set("accounts", accounts);
    this.accounts = accounts;
  }
  async removeSession(session) {
    if (typeof session !== "string" || !session) return;
    const revoked = [];
    let changed = false;
    const accounts = this.accounts.map((account) => {
      if (
        !Array.isArray(account.sessions) ||
        !account.sessions.includes(session)
      )
        return account;
      changed = true;
      const sessions = account.sessions.filter((id) => id !== session);
      if (!sessions.length) {
        revoked.push(account.id);
        return { ...account, sessions: [], revoked: true };
      }
      return { ...account, sessions };
    });
    if (!changed) return;
    await this.db.set("accounts", accounts);
    this.accounts = accounts;
    for (const [key, browser] of this.browsers)
      if (revoked.includes(browser.actor)) this.browsers.delete(key);
  }
  root() {
    return {
      id: "owner",
      label: "Deployment owner",
      role: "owner",
      sessions: [...this.config.sessions],
    };
  }
  public(actor) {
    return {
      id: actor.id,
      label: actor.label,
      role: actor.role,
      sessions: [...actor.sessions],
      permissions: permissions[actor.role],
    };
  }
  tokenActor(token) {
    if (typeof token !== "string" || token.length < 32 || token.length > 256)
      return null;
    if (equal(token, this.config.adminToken)) return this.root();
    const digest = hash(token).toString("hex");
    return (
      this.accounts.find(
        (account) =>
          !account.revoked &&
          account.expires > this.now() &&
          equal(account.digest, digest),
      ) ?? null
    );
  }
  authenticate(req) {
    if (req.headers.authorization) {
      const actor = this.tokenActor(
        req.headers.authorization.replace(/^Bearer /, ""),
      );
      if (!actor) throw httpError(401, "Access token not accepted.");
      return { actor, bearer: true };
    }
    const cookie = req.headers.cookie
      ?.split(";")
      .map((item) => item.trim())
      .find((item) => item.startsWith("nayra_session="))
      ?.slice(14);
    const browser = cookie && this.browsers.get(cookie);
    if (
      !browser ||
      browser.expires <= this.now() ||
      browser.absolute <= this.now()
    ) {
      if (cookie) this.browsers.delete(cookie);
      throw httpError(401, "Sign in to continue.");
    }
    const actor =
      browser.actor === "owner"
        ? this.root()
        : this.accounts.find(
            (account) =>
              account.id === browser.actor &&
              !account.revoked &&
              account.expires > this.now(),
          );
    if (!actor) {
      this.browsers.delete(cookie);
      throw httpError(401, "This access has been revoked or expired.");
    }
    browser.expires = this.now() + 30 * 60_000;
    return { actor, csrf: browser.csrf, cookie };
  }
  login(token) {
    const actor = this.tokenActor(token);
    if (!actor) throw httpError(401, "Access token not accepted.");
    this.prune();
    if (this.browsers.size >= 256)
      throw httpError(429, "Too many active panel sessions.");
    const cookie = randomBytes(32).toString("hex");
    const browser = {
      actor: actor.id,
      csrf: randomBytes(32).toString("hex"),
      expires: this.now() + 30 * 60_000,
      absolute: this.now() + 8 * 3600_000,
    };
    this.browsers.set(cookie, browser);
    return { cookie, csrf: browser.csrf, actor: this.public(actor) };
  }
  require(actor, permission, session) {
    if (
      !permissions[actor.role]?.includes(permission) ||
      (session && !actor.sessions.includes(session))
    )
      throw httpError(
        403,
        "Your role does not allow this action for this session.",
      );
  }
  csrf(auth, req) {
    if (
      !auth.bearer &&
      (!req.headers["x-csrf-token"] ||
        !equal(req.headers["x-csrf-token"], auth.csrf))
    )
      throw httpError(403, "Refresh the panel before trying this action.");
  }
  list() {
    return this.accounts.map(({ digest, ...account }) => account);
  }
  async create(input) {
    if (
      typeof input.label !== "string" ||
      !input.label.trim() ||
      input.label.length > 60 ||
      !["operator", "moderator", "viewer"].includes(input.role) ||
      !Array.isArray(input.sessions) ||
      !input.sessions.length ||
      input.sessions.some((id) => !this.config.sessions.includes(id)) ||
      this.accounts.filter(
        (account) => !account.revoked && account.expires > this.now(),
      ).length >= 64
    )
      throw httpError(
        400,
        "Choose a label, supported role, and at least one configured session.",
      );
    if (!Number.isInteger(input.days) || input.days < 1 || input.days > 365)
      throw httpError(400, "Access must expire in 1–365 days.");
    const token = randomBytes(32).toString("hex");
    const account = {
      id: randomUUID(),
      label: input.label.trim(),
      role: input.role,
      sessions: [...new Set(input.sessions)],
      digest: hash(token).toString("hex"),
      expires: this.now() + input.days * 86400_000,
      created: new Date(this.now()).toISOString(),
      revoked: false,
    };
    const accounts = [
      ...this.accounts.filter(
        (entry) => !entry.revoked && entry.expires > this.now(),
      ),
      account,
    ];
    await this.db.set("accounts", accounts);
    this.accounts = accounts;
    return {
      token,
      account: this.list().find((entry) => entry.id === account.id),
    };
  }
  async revoke(id) {
    const account = this.accounts.find((entry) => entry.id === id);
    if (!account) throw httpError(404, "Access grant not found.");
    const accounts = this.accounts.map((entry) =>
      entry.id === id ? { ...entry, revoked: true } : entry,
    );
    await this.db.set("accounts", accounts);
    this.accounts = accounts;
    for (const [key, browser] of this.browsers)
      if (browser.actor === id) this.browsers.delete(key);
  }
  prune() {
    for (const [key, browser] of this.browsers)
      if (browser.expires <= this.now() || browser.absolute <= this.now())
        this.browsers.delete(key);
  }
}
