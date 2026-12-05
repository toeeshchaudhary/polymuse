/**
 * Minimal, defensive ZIP (VSIX) reader.
 *
 * Supports stored and deflate entries and ZIP64 central directories. Every entry is
 * validated before extraction: no absolute paths, no `..`, no backslashes, no symlinks,
 * no duplicates, and bounded entry count / uncompressed size.
 */
import { inflateRawSync } from "node:zlib";

export interface ZipLimits {
  maxEntries: number;
  maxTotalBytes: number;
  maxEntryBytes: number;
}

export const DEFAULT_ZIP_LIMITS: ZipLimits = {
  maxEntries: 20_000,
  maxTotalBytes: 256 * 1024 * 1024,
  maxEntryBytes: 64 * 1024 * 1024
};

export interface ZipEntry {
  /** Normalized POSIX path inside the archive (directories end with "/"). */
  name: string;
  /** Uncompressed bytes; empty for directory entries. */
  data: Buffer;
  directory: boolean;
}

const SIG_EOCD = 0x06054b50;
const SIG_EOCD64 = 0x06064b50;
const SIG_EOCD64_LOCATOR = 0x07064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const FLAG_ENCRYPTED = 0x0001;
const FLAG_UTF8 = 0x0800;

function findSignature(buf: Buffer, sig: number, from: number, to: number): number {
  for (let i = to; i >= from; i--) if (buf.readUInt32LE(i) === sig) return i;
  return -1;
}

interface CentralEntry {
  name: string;
  flags: number;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
  externalAttrs: number;
}

function readZip64Extra(extra: Buffer, entry: CentralEntry) {
  let p = 0;
  while (p + 4 <= extra.length) {
    const id = extra.readUInt16LE(p);
    const size = extra.readUInt16LE(p + 2);
    p += 4;
    if (id === 0x0001) {
      let q = p;
      const take = (): number => {
        if (q + 8 > p + size) return 0;
        const v = Number(extra.readBigUInt64LE(q));
        q += 8;
        return v;
      };
      if (entry.uncompressedSize === 0xffffffff) entry.uncompressedSize = take();
      if (entry.compressedSize === 0xffffffff) entry.compressedSize = take();
      if (entry.localOffset === 0xffffffff) entry.localOffset = take();
      return;
    }
    p += size;
  }
}

/** Normalize an archive path; returns null when the path is unsafe or empty. */
export function safeEntryName(raw: string): string | null {
  if (!raw || raw.includes("\u0000")) return null;
  const name = raw.replace(/\\/g, "/");
  if (name.startsWith("/") || /^[a-zA-Z]:/.test(name)) return null;
  const segs = name.split("/");
  const clean: string[] = [];
  for (const seg of segs) {
    if (!seg || seg === ".") continue;
    if (seg === "..") return null;
    clean.push(seg);
  }
  if (!clean.length) return null;
  return clean.join("/") + (name.endsWith("/") ? "/" : "");
}

export function readZip(buf: Buffer, limits: ZipLimits = DEFAULT_ZIP_LIMITS): Map<string, ZipEntry> {
  if (buf.length < 22) throw new Error("The archive is too small to be a VSIX.");
  const eocd = findSignature(buf, SIG_EOCD, Math.max(0, buf.length - 0xffff - 22), buf.length - 22);
  if (eocd < 0) throw new Error("Not a ZIP archive (no end-of-central-directory record).");

  let entryCount = buf.readUInt16LE(eocd + 10);
  let centralOffset = buf.readUInt32LE(eocd + 16);
  let centralSize = buf.readUInt32LE(eocd + 12);

  // ZIP64: a locator sits immediately before the classic EOCD.
  if (entryCount === 0xffff || centralOffset === 0xffffffff || centralSize === 0xffffffff) {
    const locator = eocd >= 20 && buf.readUInt32LE(eocd - 20) === SIG_EOCD64_LOCATOR ? eocd - 20 : findSignature(buf, SIG_EOCD64_LOCATOR, 0, eocd);
    if (locator >= 0) {
      const eocd64Offset = Number(buf.readBigUInt64LE(locator + 8));
      if (eocd64Offset >= 0 && eocd64Offset + 56 <= buf.length && buf.readUInt32LE(eocd64Offset) === SIG_EOCD64) {
        entryCount = Number(buf.readBigUInt64LE(eocd64Offset + 32));
        centralSize = Number(buf.readBigUInt64LE(eocd64Offset + 40));
        centralOffset = Number(buf.readBigUInt64LE(eocd64Offset + 48));
      }
    }
  }

  if (!Number.isFinite(entryCount) || entryCount <= 0) throw new Error("The archive has no files.");
  if (entryCount > limits.maxEntries) throw new Error(`The archive has too many entries (${entryCount}).`);
  if (centralOffset < 0 || centralSize < 0 || centralOffset + centralSize > buf.length) throw new Error("The archive's central directory is out of bounds.");

  const entries: CentralEntry[] = [];
  let p = centralOffset;
  const end = centralOffset + centralSize;
  for (let i = 0; i < entryCount; i++) {
    if (p + 46 > end || buf.readUInt32LE(p) !== SIG_CENTRAL) throw new Error("The archive's central directory is malformed.");
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const uncompressedSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const externalAttrs = buf.readUInt32LE(p + 38);
    const localOffset = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen + extraLen + commentLen > end) throw new Error("The archive's central directory is truncated.");
    const nameBuf = buf.subarray(p + 46, p + 46 + nameLen);
    const name = nameBuf.toString(flags & FLAG_UTF8 ? "utf8" : "utf8");
    const entry: CentralEntry = { name, flags, method, compressedSize, uncompressedSize, localOffset, externalAttrs };
    readZip64Extra(buf.subarray(p + 46 + nameLen, p + 46 + nameLen + extraLen), entry);
    entries.push(entry);
    p += 46 + nameLen + extraLen + commentLen;
  }

  const out = new Map<string, ZipEntry>();
  let totalBytes = 0;
  for (const entry of entries) {
    const name = safeEntryName(entry.name);
    if (!name) throw new Error(`Unsafe path in the archive: ${entry.name}`);
    const directory = name.endsWith("/");
    // Unix symlink: high 16 bits of external attributes hold the mode; 0xA000 = symlink.
    const unixMode = entry.externalAttrs >>> 16;
    if (!directory && (unixMode & 0xf000) === 0xa000) throw new Error(`Symlinks are not allowed in extension packages: ${name}`);
    if (directory) {
      if (!out.has(name)) out.set(name, { name, data: Buffer.alloc(0), directory: true });
      continue;
    }
    if (out.has(name)) throw new Error(`Duplicate entry in the archive: ${name}`);
    if (entry.flags & FLAG_ENCRYPTED) throw new Error(`Encrypted entries are not supported: ${name}`);
    if (entry.method !== 0 && entry.method !== 8) throw new Error(`Unsupported compression method ${entry.method} for ${name}`);
    if (entry.uncompressedSize > limits.maxEntryBytes) throw new Error(`Entry too large: ${name}`);
    totalBytes += entry.uncompressedSize;
    if (totalBytes > limits.maxTotalBytes) throw new Error("The archive expands to more than the size limit.");

    const lh = entry.localOffset;
    if (lh < 0 || lh + 30 > buf.length || buf.readUInt32LE(lh) !== SIG_LOCAL) throw new Error(`Bad local header for ${name}`);
    const nameLen = buf.readUInt16LE(lh + 26);
    const extraLen = buf.readUInt16LE(lh + 28);
    const start = lh + 30 + nameLen + extraLen;
    const dataEnd = start + entry.compressedSize;
    if (dataEnd > buf.length) throw new Error(`Truncated entry: ${name}`);
    const raw = buf.subarray(start, dataEnd);
    let data: Buffer;
    if (entry.method === 0) data = Buffer.from(raw);
    else {
      try {
        data = inflateRawSync(raw, { maxOutputLength: entry.uncompressedSize ? Math.min(entry.uncompressedSize, limits.maxEntryBytes) : limits.maxEntryBytes });
      } catch {
        throw new Error(`Could not decompress ${name}.`);
      }
    }
    if (entry.uncompressedSize && data.length !== entry.uncompressedSize) throw new Error(`Size mismatch for ${name}.`);
    out.set(name, { name, data, directory: false });
  }
  return out;
}
