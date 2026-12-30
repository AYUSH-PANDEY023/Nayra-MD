import makeWASocket, {
  DisconnectReason,
  Browsers,
  WAMessageStubType,
  WAMessageStatus,
} from "@whiskeysockets/baileys";
import { createAuthState } from "./storage/auth.js";
import { BoundedCache } from "./core/cache.js";
import { Automation } from "./core/automation.js";
import { isCommandMessage } from "./core/dispatcher.js";

const terminalReasons = new Set([
  DisconnectReason.loggedOut,
  DisconnectReason.badSession,
  DisconnectReason.connectionReplaced,
  DisconnectReason.multideviceMismatch,
  DisconnectReason.forbidden,
]);

export class BotSession {
  constructor({
    config,
    store,
    dispatcher,
    logger,
    fatal,
    makeSocket = makeWASocket,
    onJoinRequest,
  }) {
    Object.assign(this, {
      config,
      store,
      dispatcher,
      logger,
      fatal,
      makeSocket,
      onJoinRequest,
    });
    this.state = "disconnected";
    this.automation = new Automation({ config, dispatcher, logger });
    this.socket = null;
    this.enabled = false;
    this.attempt = 0;
    this.generation = 0;
    this.inbound = { received: 0, forwarded: 0, ignored: 0 };
    this.delivery = { failed: 0, lastError: null };
    this.groups = new BoundedCache(128, 300_000);
    this.retry = new BoundedCache(1024, 120_000);
    this.devices = new BoundedCache(1024, 300_000);
    this.calls = new BoundedCache(128, 30_000);
    this.placeholders = new BoundedCache(512, 120_000);
    this.sweep = setInterval(() => {
      for (const cache of [
        this.groups,
        this.retry,
        this.devices,
        this.calls,
        this.placeholders,
      ])
        cache.prune();
    }, 30_000).unref();
    this.checkpoint = setInterval(() => {
      if (
        this.state === "connected" &&
        this.auth?.state.creds.registered &&
        !this.savingCheckpoint
      ) {
        this.savingCheckpoint = true;
        void this.auth
          .saveCreds()
          .catch((error) => this.fatal(error))
          .finally(() => {
            this.savingCheckpoint = false;
          });
      }
    }, config.authCheckpointMs ?? 60_000).unref();
  }
  async connect() {
    if (this.closing) await this.closing;
    this.enabled = true;
    if (this.starting) return this.starting;
    if (this.socket || this.reconnectTimer) return;
    this.starting = this.open().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }
  async open() {
    const generation = ++this.generation;
    this.state = "connecting";
    this.logger.info("session_connecting");
    try {
      // WhatsApp has already removed this device, so the saved login can only
      // be rejected again. Start fresh, so the account can be linked again.
      if (this.unlinked) {
        await this.clearAuth();
        this.unlinked = false;
      }
      this.auth = await createAuthState(this.store, this.config, this.fatal);
      if (!this.enabled || generation !== this.generation) return;
      const socket = this.makeSocket({
        auth: this.auth.state,
        logger: this.logger.child(
          { component: "transport" },
          { level: "silent" },
        ),
        browser: Browsers.ubuntu("Chrome"),
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false,
        markOnlineOnConnect: this.config.markOnlineOnConnect ?? false,
        emitOwnEvents: false,
        connectTimeoutMs: 20_000,
        qrTimeout: 45_000,
        defaultQueryTimeoutMs: 15_000,
        enableRecentMessageCache: false,
        maxMsgRetryCount: 2,
        msgRetryCounterCache: this.retry,
        userDevicesCache: this.devices,
        callOfferCache: this.calls,
        placeholderResendCache: this.placeholders,
        cachedGroupMetadata: async (jid) => {
          const cached = this.groups.get(jid);
          if (cached) return cached;
          const metadata = await socket.groupMetadata(jid);
          if (metadata.participants.length <= 512)
            this.groups.set(jid, metadata);
          return metadata;
        },
        getMessage: async () => undefined,
        shouldIgnoreJid: (jid) =>
          (jid.endsWith("@broadcast") &&
            !(
              jid === "status@broadcast" &&
              (this.config.autoStatusView || this.config.autoStatusReact)
            )) ||
          jid.endsWith("@newsletter"),
      });
      this.socket = socket;
      const auth = this.auth;
      socket.ev.on("creds.update", () => {
        void auth.saveCreds().catch((err) => this.fatal(err));
      });
      socket.ev.on("connection.update", (update) => {
        if (generation !== this.generation) return;
        const task = this.onConnection(update, socket).catch((err) =>
          this.fatal(err),
        );
        if (update.connection === "close")
          this.closing = task.finally(() => {
            this.closing = null;
          });
      });
      socket.ev.on("messages.upsert", ({ messages, type }) => {
        if (generation !== this.generation) return;
        this.inbound.received += messages.length;
        if (type !== "notify" || this.state !== "connected") {
          // Commands sent while the connection was down arrive as "append"
          // once it is back. The dispatcher runs the recent ones and tells
          // the sender about older ones, instead of losing them.
          const missed =
            type === "append" && this.state === "connected"
              ? messages.filter(
                  (message) =>
                    message.key?.remoteJid !== "status@broadcast" &&
                    isCommandMessage(message.message, this.config.prefix),
                )
              : [];
          this.inbound.forwarded += missed.length;
          this.inbound.ignored += messages.length - missed.length;
          for (const message of missed) this.dispatcher.accept(message, socket);
          if (this.config.reviveDebug && this.dispatcher.reviveHandler) {
            const now = Date.now();
            for (const message of messages) {
              const { key, messageTimestamp } = message;
              const age = now - Number(messageTimestamp) * 1000;
              if (
                key?.id &&
                /@(g\.us|lid|s\.whatsapp\.net)$/.test(key.remoteJid) &&
                age >= -30_000 &&
                age <= 120_000
              )
                this.dispatcher.reviveHandler.remember(
                  message,
                  socket.user,
                  type === "append" ? "append" : "connecting",
                );
            }
          }
          return;
        }
        for (const message of messages) {
          if (message.key?.remoteJid !== "status@broadcast") {
            this.inbound.forwarded++;
            this.dispatcher.accept(message, socket);
          }
          this.automation.accept(
            message,
            socket,
            () => generation === this.generation && this.state === "connected",
          );
        }
      });
      const rememberContacts = (contacts) => {
        if (generation === this.generation)
          this.dispatcher.rememberContacts?.(contacts);
      };
      socket.ev.on("contacts.upsert", rememberContacts);
      socket.ev.on("contacts.update", rememberContacts);
      socket.ev.on("call", (calls) => {
        if (generation !== this.generation || this.state !== "connected")
          return;
        for (const call of calls)
          this.automation.call(
            call,
            socket,
            () => generation === this.generation && this.state === "connected",
          );
      });
      socket.ev.on("groups.update", (groups) => {
        for (const group of groups) this.groups.del(group.id);
      });
      if (this.onJoinRequest)
        socket.ev.on("group.join-request", (event) => {
          if (
            generation === this.generation &&
            this.state === "connected" &&
            event.action === "created"
          )
            this.onJoinRequest();
        });
      socket.ev.on("group-participants.update", (event) => {
        this.groups.del(event.id);
        if (generation === this.generation && this.state === "connected")
          this.dispatcher.acceptGroupEvent?.("participants", event, socket);
      });
      socket.ev.on("messages.delete", (event) => {
        if (generation !== this.generation) return;
        this.dispatcher.reviveHandler?.forget(event);
      });
      socket.ev.on("messages.update", (updates) => {
        if (generation !== this.generation || this.state !== "connected")
          return;
        for (const { key, update } of updates) {
          if (key.fromMe && update.status === WAMessageStatus.ERROR) {
            const code = update.messageStubParameters?.[0];
            const reason = /^\d{1,4}$/.test(code ?? "")
              ? Number(code)
              : undefined;
            this.delivery.failed++;
            this.delivery.lastError = reason ?? null;
            this.logger.warn({ reason }, "message_delivery_failed");
          }
          if (update.messageStubType === WAMessageStubType.REVOKE)
            this.dispatcher.acceptGroupEvent?.("revoke", key, socket);
          else if (update.message && key?.remoteJid && key.id)
            this.dispatcher.reviveHandler?.remember(
              { key, message: update.message },
              socket.user,
              "update",
            );
        }
      });
    } catch (error) {
      this.state = "error";
      this.enabled = false;
      throw error;
    }
  }
  clearPairing() {
    this.qr = null;
    this.pairCode = null;
    this.pairExpires = 0;
  }
  async onConnection({ connection, qr, lastDisconnect }, socket) {
    if (qr && (!this.pairCode || this.pairExpires <= Date.now())) {
      if (this.state !== "awaiting-pairing")
        this.logger.info("session_pairing_ready");
      this.pairCode = null;
      this.qr = qr;
      this.pairExpires = Date.now() + 45_000;
      this.state = "awaiting-pairing";
    }
    if (connection === "open") {
      this.clearPairing();
      this.state = "connected";
      this.attempt = 0;
      this.logger.info("session_connected");
    }
    if (connection !== "close") return;
    const reason = lastDisconnect?.error?.output?.statusCode;
    this.clearPairing();
    this.socket = null;
    this.generation++;
    this.automation.reset();
    socket.ev.removeAllListeners("connection.update");
    socket.ev.removeAllListeners("messages.upsert");
    socket.ev.removeAllListeners("contacts.upsert");
    socket.ev.removeAllListeners("contacts.update");
    socket.ev.removeAllListeners("creds.update");
    socket.ev.removeAllListeners("groups.update");
    socket.ev.removeAllListeners("group-participants.update");
    socket.ev.removeAllListeners("group.join-request");
    socket.ev.removeAllListeners("messages.update");
    socket.ev.removeAllListeners("messages.delete");
    this.dispatcher.reviveHandler?.clear();
    socket.ev.removeAllListeners("call");
    this.dispatcher.groups?.clear();
    await this.auth.flush();
    this.logger.warn({ reason }, "session_disconnected");
    if (reason === DisconnectReason.loggedOut) this.unlinked = true;
    if (!this.enabled || terminalReasons.has(reason)) {
      this.enabled = false;
      this.state = terminalReasons.has(reason)
        ? "needs-attention"
        : "disconnected";
      return;
    }
    if (++this.attempt > 10) {
      this.enabled = false;
      this.state = "needs-attention";
      this.logger.warn(
        { attempt: this.attempt, reason },
        "session_reconnect_exhausted",
      );
      return;
    }
    this.state = "reconnecting";
    const delay =
      reason === DisconnectReason.restartRequired
        ? 1000
        : Math.min(60_000, 1000 * 2 ** (this.attempt - 1)) +
          Math.floor(Math.random() * 500);
    this.logger.warn(
      { attempt: this.attempt, delayMs: delay, reason },
      "session_reconnect_scheduled",
    );
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.enabled) void this.connect().catch((err) => this.fatal(err));
    }, delay).unref();
  }
  async pair(phone) {
    if (!/^[1-9]\d{6,14}$/.test(phone))
      throw Object.assign(
        new Error("Enter 7–15 international digits, without + or spaces."),
        { status: 400 },
      );
    if (this.pairing)
      throw Object.assign(new Error("A pairing request is already running."), {
        status: 409,
      });
    if (
      this.state !== "awaiting-pairing" ||
      this.auth?.state.creds.registered ||
      this.pairExpires <= Date.now()
    )
      throw Object.assign(
        new Error("Connect first and wait for a fresh QR code."),
        { status: 409 },
      );
    if (this.pairCode) return this.pairCode;
    if (!this.qr)
      throw Object.assign(
        new Error("Connect first and wait for a fresh QR code."),
        { status: 409 },
      );
    this.pairing = true;
    const socket = this.socket;
    const generation = this.generation;
    try {
      const code = await socket.requestPairingCode(phone);
      if (generation !== this.generation || this.socket !== socket)
        throw Object.assign(new Error("Connection changed. Try again."), {
          status: 409,
        });
      this.pairCode = code;
      this.qr = null;
      this.pairExpires = Date.now() + 60_000;
      await this.auth.saveCreds();
      return code;
    } finally {
      this.pairing = false;
    }
  }
  snapshot() {
    const fresh =
      this.pairExpires > Date.now() && this.state === "awaiting-pairing";
    return {
      state: this.state,
      qr: fresh ? this.qr : null,
      code: fresh ? this.pairCode : null,
      expiresAt: fresh ? this.pairExpires : null,
      enabled: this.enabled,
      inbound: { ...this.inbound },
      delivery: { ...this.delivery },
      identity: this.auth?.state.creds.me?.id?.replace(/:\d+(?=@)/, "") ?? null,
      auth: {
        encrypted: true,
        restored: this.auth?.loaded ?? false,
        lastSavedAt: this.auth?.lastSavedAt ?? null,
      },
    };
  }
  async disconnect() {
    this.enabled = false;
    this.generation++;
    this.automation.reset();
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.clearPairing();
    this.state = "disconnected";
    const socket = this.socket;
    this.socket = null;
    this.dispatcher.reviveHandler?.clear();
    if (socket) {
      for (const event of [
        "connection.update",
        "messages.upsert",
        "contacts.upsert",
        "contacts.update",
        "creds.update",
        "groups.update",
        "group-participants.update",
        "group.join-request",
        "messages.update",
        "messages.delete",
        "call",
      ])
        socket.ev.removeAllListeners(event);
      socket.end(new Error("Operator disconnected"));
    }
    if (this.starting) await this.starting;
    if (this.closing) await this.closing;
    await this.automation.close();
    if (this.auth) await this.auth.flush();
    this.dispatcher.groups?.clear();
    for (const cache of [
      this.groups,
      this.retry,
      this.devices,
      this.calls,
      this.placeholders,
    ])
      cache.clear();
  }
  // Deletes the saved login. Chats, games and settings are kept.
  async clearAuth() {
    const namespace = `${this.config.sessionId}:auth`;
    let after = "";
    for (;;) {
      const rows = await this.store.list(namespace, { after, limit: 1000 });
      if (!rows.length) break;
      after = rows.at(-1).key;
      await this.store.setMany(
        namespace,
        Object.fromEntries(rows.map((row) => [row.key, null])),
      );
    }
    this.auth = null;
  }
  async close() {
    clearInterval(this.sweep);
    clearInterval(this.checkpoint);
    await this.disconnect();
  }
}
