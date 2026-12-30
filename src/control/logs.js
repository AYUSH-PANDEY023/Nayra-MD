import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { sealedStore } from "../storage/crypto.js";
import { validDay, utcDay } from "../core/usage.js";
import { diagnosticCode, logText } from "../logger.js";
import { reviveSummary } from "../core/revive-debug.js";

export class LogBuffer extends EventEmitter {
  constructor(max = 1500) {
    super();
    this.setMaxListeners(64);
    this.max = max;
    this.rows = [];
    this.sequence = 0;
  }
  push(input, session = "panel") {
    if (!input || typeof input !== "object") return;
    const row = {
      id: ++this.sequence,
      time:
        typeof input.time === "string"
          ? input.time.slice(0, 32)
          : new Date().toISOString(),
      session,
      level: Number(input.level) || 30,
      event: /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(
        input.msg ?? input.event ?? "",
      )
        ? (input.msg ?? input.event).slice(0, 96)
        : "application_event",
    };
    if (session === "panel" && row.event.startsWith("release_")) {
      if (/^[a-f0-9]{40}$/.test(input.commit)) row.commit = input.commit;
      for (const key of ["version", "latest"])
        if (/^v\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(input[key]))
          row[key] = input[key];
      if (row.event === "release_start") {
        row.node = process.version;
        row.platform = `${process.platform}/${process.arch}`;
      }
    }
    if (/^[a-z0-9_-]{1,48}$/i.test(input.action ?? ""))
      row.action = input.action;
    for (const name of ["plugin", "command", "invokedAs", "actor"])
      if (/^[a-z0-9-]{1,48}$/i.test(input[name] ?? "")) row[name] = input[name];
    if (
      typeof input.traceId === "string" &&
      /^[a-f0-9]{12}$/.test(input.traceId)
    )
      row.traceId = input.traceId;
    for (const key of [
      "durationMs",
      "workerPid",
      "rssMiB",
      "heapMiB",
      "limitMiB",
      "activeCommands",
      "attempt",
      "delayMs",
      "pluginCount",
    ])
      if (Number.isSafeInteger(input[key]) && input[key] >= 0)
        row[key] = input[key];
    if (["sqlite", "postgres", "mongodb"].includes(input.database))
      row.database = input.database;
    if (
      ["TubePull", "YouTube", "FAA", "WhatsApp", "YouTube CDN"].includes(
        input.provider,
      )
    )
      row.provider = input.provider;
    if (
      ["search", "metadata", "thumbnail", "download", "delivery"].includes(
        input.stage,
      )
    )
      row.stage = input.stage;
    if (row.event === "revive_debug" && input.snapshot)
      row.revive = reviveSummary(input.snapshot);
    if (typeof input.reason === "number") row.reason = input.reason;
    else if (/^[a-z][a-z_]{0,39}$/.test(input.reason ?? ""))
      row.reason = input.reason;
    if (/^[A-Za-z][A-Za-z0-9]{0,47}Error$|^Error$/.test(input.err?.type ?? ""))
      row.error = input.err.type;
    if (row.event === "panel_failed") {
      const detail = logText(input.detail, 200);
      if (detail) row.detail = detail;
    }
    const errorCode = diagnosticCode(input.err?.code);
    if (errorCode !== undefined) row.errorCode = errorCode;
    if (
      Number.isInteger(input.err?.status) &&
      input.err.status >= 400 &&
      input.err.status <= 599
    )
      row.httpStatus = input.err.status;
    // Chat and sender details for commands, chatbot replies and group activity.
    const chatActivity =
      /^chatbot_/.test(row.event) ||
      ["moderation_action", "group_greeting"].includes(row.event);
    if ((/^command_/.test(row.event) && row.command) || chatActivity) {
      if (["group", "pm"].includes(input.chatType))
        row.chatType = input.chatType;
      if (["button", "text", "touch", "ai"].includes(input.via))
        row.via = input.via;
      for (const [key, max] of [
        ["prefix", 8],
        ["chatName", 80],
        ["chatId", 64],
        ["senderName", 80],
        ["senderId", 24],
      ]) {
        const text = logText(input[key], max);
        if (text) row[key] = text;
      }
      if (Number.isSafeInteger(input.replies) && input.replies >= 0)
        row.replies = input.replies;
    }
    if (/^chatbot_/.test(row.event)) {
      for (const key of ["model", "guard", "searchModel"])
        if (/^[a-z0-9][a-z0-9_.:/-]{0,119}$/i.test(input[key] ?? ""))
          row[key] = input[key];
      if (["passed", "blocked"].includes(input.verdict))
        row.verdict = input.verdict;
      for (const key of ["quoted", "screenedQuote", "told"])
        if (typeof input[key] === "boolean") row[key] = input[key];
      for (const key of ["inputChars", "outputChars"])
        if (Number.isSafeInteger(input[key]) && input[key] >= 0)
          row[key] = input[key];
      if (/^[a-z]{1,16}$/.test(input.style ?? "")) row.style = input.style;
      // Message text only arrives here when CHATBOT_LOG_TEXT=true.
      if (["ran", "confirm"].includes(input.agentAction))
        row.agentAction = input.agentAction;
      if (Number.isSafeInteger(input.lookups) && input.lookups >= 0)
        row.lookups = input.lookups;
      for (const [key, max] of [
        ["agentCommand", 100],
        ["webSearch", 200],
        ["input", 300],
        ["quote", 200],
        ["output", 500],
      ]) {
        const text = logText(input[key], max);
        if (text) row[key] = text;
      }
    }
    if (["moderation_action", "group_greeting"].includes(row.event)) {
      if (
        [
          "deleted_link",
          "deleted_status_mention",
          "reposted_deleted_message",
          "welcome",
          "goodbye",
        ].includes(input.action)
      )
        row.action = input.action;
      if (Number.isSafeInteger(input.count) && input.count >= 0)
        row.count = input.count;
    }
    if (row.event === "control_panel_ready") {
      if (/^[a-z0-9.:-]{1,255}$/i.test(input.address ?? ""))
        row.address = input.address;
      if (Number.isInteger(input.port) && input.port > 0 && input.port <= 65535)
        row.port = input.port;
      if (
        Number.isInteger(input.sessions) &&
        input.sessions > 0 &&
        input.sessions <= 32
      )
        row.sessions = input.sessions;
    }
    if (
      ["panel_stopped", "session_worker_exited"].includes(row.event) &&
      Number.isInteger(input.exitCode)
    )
      row.exitCode = input.exitCode;
    if (row.event === "api_request_failed") {
      if (
        Number.isInteger(input.httpStatus) &&
        input.httpStatus >= 400 &&
        input.httpStatus <= 599
      )
        row.httpStatus = input.httpStatus;
      if (
        ["GET", "POST", "HEAD", "OPTIONS", "PUT", "PATCH", "DELETE"].includes(
          input.method,
        )
      )
        row.method = input.method;
    }
    this.rows.push(row);
    if (this.rows.length > this.max) this.rows.shift();
    this.emit("entry", row);
    return row;
  }
  list(sessions) {
    return this.rows
      .filter((row) => sessions.includes(row.session))
      .slice(-250);
  }
}

export class Audit {
  constructor(store, config) {
    this.store = store;
    this.config = config;
    this.namespace = "control:audit";
    this.db = sealedStore(store, config, this.namespace);
  }
  async record(actor, action, session, outcome, target) {
    const time = new Date().toISOString();
    const row = {
      time,
      actor: actor.id,
      role: actor.role,
      action,
      session,
      outcome,
      ...(target ? { target } : {}),
    };
    await this.db.set(`${time}:${randomUUID()}`, row);
    return row;
  }
  async list(day = utcDay(), after = "", sessions) {
    if (
      !validDay(day) ||
      after.length > 100 ||
      (after && !after.startsWith(day))
    )
      throw Object.assign(new Error("Invalid audit date or cursor."), {
        status: 400,
      });
    const rows = await this.store.list(this.namespace, {
      prefix: day,
      after,
      limit: 200,
    });
    const entries = await Promise.all(rows.map((row) => this.db.get(row.key)));
    return {
      rows: entries.filter((entry) => sessions.includes(entry.session)),
      next: rows.length === 200 ? rows.at(-1).key : null,
    };
  }
}
