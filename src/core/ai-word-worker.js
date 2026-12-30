import { parentPort, workerData } from "node:worker_threads";
import { crc32 } from "node:zlib";
import { CompoundFile, hasOleMagic, ns, parseXml } from "@mdgate/containers";
import { toMarkdown } from "@mdgate/doc";
import { fromBufferPromise } from "yauzl";

function check(valid) {
  if (!valid) throw new Error("Unsupported Word file");
}

async function legacyWord(bytes) {
  check(hasOleMagic(bytes));
  const doc = CompoundFile.open(bytes);
  check(
    doc.exists("WordDocument") &&
      (doc.exists("0Table") || doc.exists("1Table")),
  );
  check(
    !doc
      .readRootStorage()
      .some(
        ({ name, type }) =>
          type === 1 || /vba|macro|objectpool|encrypt/i.test(name),
      ),
  );
  const stream = Buffer.from(doc.readStream("WordDocument"));
  check(
    stream.readUInt16LE(0) === 0xa5ec && !(stream.readUInt16LE(10) & 0x8100),
  );
  return toMarkdown(bytes);
}

async function xmlPart(zip, entry, limit) {
  check(entry && entry.uncompressedSize <= limit);
  const chunks = [];
  let size = 0;
  for await (const chunk of await zip.openReadStreamPromise(entry)) {
    size += chunk.length;
    check(size <= limit);
    chunks.push(chunk);
  }
  const data = Buffer.concat(chunks);
  check(size === entry.uncompressedSize && crc32(data) === entry.crc32);
  const xml = new TextDecoder("utf-8", { fatal: true }).decode(data);
  check(!/<!DOCTYPE|<!ENTITY|\x00/i.test(xml));
  const roots = parseXml(data).childElems();
  check(roots.length === 1);
  return roots[0];
}

async function modernWord(bytes) {
  check(bytes.readUInt32LE(0) === 0x04034b50);
  const zip = await fromBufferPromise(bytes, { strictFileNames: true });
  try {
    check(zip.entryCount <= 256);
    const entries = new Map();
    let total = 0;
    for await (const item of zip.eachEntry()) {
      const name = item.fileName;
      total += item.uncompressedSize;
      check(
        total <= 12 * 1024 * 1024 && !item.isEncrypted() && !entries.has(name),
      );
      check(
        !/vbaProject|activeX|embeddings|\.(bin|exe|zip|js|dll|cmd|bat|ps1)$/i.test(
          name,
        ),
      );
      entries.set(name, item);
    }
    const types = await xmlPart(zip, entries.get("[Content_Types].xml"), 65536);
    check(
      types
        .childElems()
        .some(
          (item) =>
            item.local === "Override" &&
            item.attrUnqualified("PartName") === "/word/document.xml" &&
            item.attrUnqualified("ContentType") ===
              "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
        ),
    );
    const root = await xmlPart(
      zip,
      entries.get("word/document.xml"),
      1024 * 1024,
    );
    check(root.is(ns.W, "document"));
    const body = root.find(ns.W, "body");
    check(body);
    const text = [];
    for (const el of body.descendantElems()) {
      if (el.is(ns.W, "t")) text.push(el.text());
      if (el.is(ns.W, "tab")) text.push("\t");
      if (el.is(ns.W, "p") || el.is(ns.W, "br")) text.push("\n");
    }
    return text.join("").trim();
  } finally {
    zip.close();
  }
}

const data = Buffer.from(workerData.data);
const text = await (workerData.ext === "doc"
  ? legacyWord(data)
  : modernWord(data));
parentPort.postMessage(text.slice(0, 24001));
