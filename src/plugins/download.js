import { request } from "node:https";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";
import { PluginError, MAX_PLUGIN_BYTES } from "./manifest.js";

const denied = new BlockList();
for (const [ip, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
])
  denied.addSubnet(ip, prefix, "ipv4");
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
for (const [ip, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
])
  denied.addSubnet(ip, prefix, "ipv6");

export function isPublicAddress(address) {
  const family = isIP(address);
  return family === 4
    ? !denied.check(address, "ipv4")
    : family === 6 &&
        globalV6.check(address, "ipv6") &&
        !denied.check(address, "ipv6");
}
export function publicUrl(source) {
  let url;
  try {
    url = new URL(source);
  } catch {
    throw new PluginError("Enter a public HTTPS URL.");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.href.length > 2048
  )
    throw new PluginError(
      "Use a public HTTPS URL without embedded credentials.",
    );
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    (isIP(host) && !isPublicAddress(host))
  )
    throw new PluginError("Local and private network URLs are not allowed.");
  return url;
}

export async function downloadBytes(
  source,
  {
    signal,
    maxBytes = Infinity,
    timeoutMs = 10_000,
    destination,
    headers,
    // A stream that turns the received bytes into the saved ones.
    transform,
  } = {},
) {
  const deadline = AbortSignal.any([
    AbortSignal.timeout(timeoutMs),
    ...(signal ? [signal] : []),
  ]);
  let url = publicUrl(source);
  try {
    for (let redirects = 0; redirects <= 3; redirects++) {
      deadline.throwIfAborted();
      const host = url.hostname.replace(/^\[|\]$/g, "");
      const addresses = isIP(host)
        ? [{ address: host, family: isIP(host) }]
        : await lookup(host, { all: true });
      if (
        !addresses.length ||
        addresses.some((item) => !isPublicAddress(item.address))
      )
        throw new PluginError(
          "Local and private network addresses are not allowed.",
        );
      deadline.throwIfAborted();
      const address = addresses[0];
      const result = await new Promise((resolve, reject) => {
        let streaming = false;
        const req = request(
          url,
          {
            agent: false,
            signal: deadline,
            family: address.family,
            headers: {
              "User-Agent": "Nayra-MD",
              Accept: "*/*",
              ...headers,
            },
            lookup(_host, options, callback) {
              if (options.all) callback(null, [address]);
              else callback(null, address.address, address.family);
            },
          },
          (response) => {
            if (response.statusCode !== 200) {
              response.destroy();
              return resolve({
                status: response.statusCode,
                location: response.headers.location,
              });
            }
            if (Number(response.headers["content-length"]) > maxBytes) {
              response.on("error", reject);
              response.destroy(
                new PluginError("Download exceeds the size limit."),
              );
              return;
            }
            let bytes = 0;
            if (destination) {
              streaming = true;
              pipeline(
                response,
                async function* (source) {
                  for await (const chunk of source) {
                    bytes += chunk.length;
                    if (bytes > maxBytes)
                      throw new PluginError("Download exceeds the size limit.");
                    yield chunk;
                  }
                },
                ...(transform ? [transform()] : []),
                createWriteStream(destination, { flags: "wx", mode: 0o600 }),
                { signal: deadline },
              ).then(() => resolve({ status: 200, bytes }), reject);
              return;
            }
            const chunks = [];
            response.on("data", (chunk) => {
              bytes += chunk.length;
              if (bytes > maxBytes)
                response.destroy(
                  new PluginError("Download exceeds the size limit."),
                );
              else chunks.push(chunk);
            });
            response.on("error", reject);
            response.on("end", () => {
              resolve({ status: 200, bytes: Buffer.concat(chunks) });
            });
          },
        );
        req.on("error", (error) => {
          if (!streaming) reject(error);
        });
        req.end();
      });
      if (result.status === 200) return result.bytes;
      if (
        [301, 302, 303, 307, 308].includes(result.status) &&
        result.location &&
        redirects < 3
      ) {
        url = publicUrl(new URL(result.location, url).href);
        continue;
      }
      throw new PluginError(
        `Download failed (HTTP ${result.status}). Use a raw text URL.`,
      );
    }
  } catch (error) {
    if (error instanceof PluginError) throw error;
    throw new PluginError(
      deadline.aborted
        ? "Plugin request timed out or was cancelled."
        : "Could not download the plugin. Check its public URL and try again.",
    );
  }
}

export async function downloadText(
  source,
  { maxBytes = MAX_PLUGIN_BYTES, ...options } = {},
) {
  const bytes = await downloadBytes(source, { ...options, maxBytes });
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new PluginError("URL must return UTF-8 text.");
  }
}

export async function pluginSource(
  source,
  { requestText = downloadText, signal } = {},
) {
  let url = publicUrl(source);
  if (url.hostname === "gist.github.com") {
    const parts = url.pathname.split("/").filter(Boolean);
    const index =
      parts.length === 1 ||
      (parts.length === 2 &&
        /^[a-f0-9]{20,40}$/i.test(parts[0]) &&
        /^[a-f0-9]{40}$/i.test(parts[1]))
        ? 0
        : 1;
    if (
      !/^[a-f0-9]{8,40}$/i.test(parts[index] ?? "") ||
      parts.length > index + 2
    )
      throw new PluginError("Invalid GitHub Gist URL.");
    const id = parts[index];
    const revision = parts[index + 1];
    if (revision && !/^[a-f0-9]{40}$/i.test(revision))
      throw new PluginError("Invalid Gist revision.");
    let gist;
    try {
      gist = JSON.parse(
        await requestText(
          `https://api.github.com/gists/${id}${revision ? `/${revision}` : ""}`,
          { signal, maxBytes: 2_100_000 },
        ),
      );
    } catch (error) {
      if (error instanceof PluginError) throw error;
      throw new PluginError("Could not read the Gist metadata.");
    }
    const files = Object.values(gist.files ?? {}).filter((file) =>
      /\.m?js$/i.test(file.filename ?? ""),
    );
    const requested = url.searchParams.get("file");
    const selected = requested
      ? files.find((file) => file.filename === requested)
      : url.hash
        ? files.find(
            (file) =>
              `#file-${file.filename.toLowerCase().replace(/[^a-z0-9]/g, "-")}` ===
              url.hash,
          )
        : files.length === 1
          ? files[0]
          : null;
    if (
      !selected ||
      !selected.raw_url?.startsWith("https://gist.githubusercontent.com/")
    )
      throw new PluginError(
        "Choose one JavaScript file using its raw Gist URL or ?file=filename.js.",
      );
    url = publicUrl(selected.raw_url);
  } else if (
    url.hostname === "github.com" &&
    /^\/[^/]+\/[^/]+\/blob\//.test(url.pathname)
  ) {
    url = publicUrl(
      `https://raw.githubusercontent.com${url.pathname.replace("/blob/", "/")}`,
    );
  }
  return requestText(url.href, { signal });
}
