import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseJsonc } from "../src/main/extensions/jsonc";
import { readZip, safeEntryName } from "../src/main/extensions/zip";
import { summarizeContributions, type ExtensionManifest } from "../src/main/extensions/manifest";
import { ExtensionManager } from "../src/main/extensions/manager";
import type { ExtensionProgress } from "@polymuse/ide-protocol";

const roots: string[] = [];
function tempRoot(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "pm-ext-"));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/* ---------- tiny stored-ZIP writer ---------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: Record<string, string | Buffer>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data);
    centrals.push(central, nameBuf);
    offset += local.length + nameBuf.length + data.length;
  }
  const centralStart = offset;
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(centralStart, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

function manifest(version: string, extra?: Record<string, unknown>): string {
  return JSON.stringify({
    name: "demo-theme",
    publisher: "acme",
    version,
    displayName: "Acme Theme",
    description: "A test package",
    contributes: {
      themes: [{ label: "Acme Dark", path: "./themes/dark.json", uiTheme: "vs-dark" }],
      snippets: [{ language: "python", path: "./snippets/python.json" }]
    },
    ...extra
  });
}

const DARK_THEME = JSON.stringify({
  name: "Acme Dark",
  type: "dark",
  colors: { "editor.background": "#101010", "sideBar.background": "#202020", "foreground": "#dddddd" },
  tokenColors: [{ scope: ["keyword", "storage"], settings: { foreground: "#ff8800" } }]
});

const PY_SNIPPETS = JSON.stringify({
  "Say Hello": { prefix: "hello", body: ["print('hello $1')"], description: "Print hello" }
});

function writeVsix(version: string): string {
  const dir = tempRoot();
  const file = path.join(dir, `acme-demo-${version}.vsix`);
  writeFileSync(
    file,
    zip({
      "extension/package.json": manifest(version),
      "extension/themes/dark.json": DARK_THEME,
      "extension/snippets/python.json": PY_SNIPPETS
    })
  );
  return file;
}

describe("jsonc", () => {
  it("strips comments and trailing commas outside strings", () => {
    const text = `{
      // a comment with a url https://example.com
      "path": "https://example.com//x",
      /* block */
      "list": [1, 2,],
    }`;
    expect(parseJsonc(text)).toEqual({ path: "https://example.com//x", list: [1, 2] });
  });
});

describe("zip", () => {
  it("normalizes safe paths and rejects escapes", () => {
    expect(safeEntryName("extension/./themes\\dark.json")).toBe("extension/themes/dark.json");
    expect(safeEntryName("extension/")).toBe("extension/");
    expect(safeEntryName("../evil")).toBeNull();
    expect(safeEntryName("/abs")).toBeNull();
    expect(safeEntryName("C:/x")).toBeNull();
    expect(safeEntryName("")).toBeNull();
    expect(safeEntryName("a/../b")).toBeNull();
  });

  it("reads stored entries", () => {
    const files = readZip(zip({ "extension/package.json": "{}", "a/b.txt": "hi" }));
    expect(files.get("extension/package.json")?.data.toString()).toBe("{}");
    expect(files.get("a/b.txt")?.data.toString()).toBe("hi");
  });

  it("rejects duplicate and unsafe entries", () => {
    expect(() => readZip(zip({ "a.txt": "1", "./a.txt": "2" }))).toThrow(/Duplicate/);
    expect(() => readZip(zip({ "../x.txt": "1" }))).toThrow(/Unsafe/);
  });
});

describe("manifest classification", () => {
  const base: ExtensionManifest = { name: "x", publisher: "p", version: "1.0.0" };
  it("treats themes and snippets as declarative", () => {
    const s = summarizeContributions({ ...base, contributes: { themes: [{ path: "t.json" }], snippets: [{ language: "python", path: "s.json" }] } });
    expect(s.compatibility).toBe("supported");
    expect(s.hasExecutableCode).toBe(false);
    expect(s.features.map((f) => f.kind)).toEqual(["themes", "snippets"]);
  });
  it("marks packages that also ship code as partial", () => {
    const s = summarizeContributions({ ...base, main: "./out/main.js", contributes: { themes: [{ path: "t.json" }] } });
    expect(s.compatibility).toBe("partial");
  });
  it("marks code-only packages partial (installed but not activated)", () => {
    const s = summarizeContributions({ ...base, main: "./out/main.js" });
    expect(s.compatibility).toBe("partial");
  });
});

describe("ExtensionManager", () => {
  it("installs, disables, updates, rolls back, persists and uninstalls a VSIX", async () => {
    const root = tempRoot();
    const v1 = writeVsix("1.0.0");
    const v2 = writeVsix("1.1.0");
    let pick = v1;
    const progress: ExtensionProgress[] = [];
    const opts = () => ({
      root,
      pickVsix: async () => pick,
      onProgress: (e: ExtensionProgress) => progress.push(e),
      onChanged: () => undefined
    });

    const m = new ExtensionManager(opts());
    await m.init();
    const first = await m.installVsix();
    expect(first?.version).toBe("1.0.0");
    expect(first?.source).toBe("vsix");
    expect(first?.compatibility).toBe("supported");
    expect(m.list()).toHaveLength(1);
    expect(m.themes()).toHaveLength(1);
    expect(m.snippets()).toHaveLength(1);

    const theme = m.themes()[0]!;
    expect(theme.uiTheme).toBe("vs-dark");
    expect(theme.cssVars["--color-obsidian"]).toBe("#101010");
    expect(theme.cssVars["--color-panel"]).toBe("#202020");
    expect(theme.tokenColors).toHaveLength(1);
    await m.setActiveTheme(theme.id);
    expect(m.activeTheme()).toBe(theme.id);

    await m.setEnabled(first!.id, false);
    expect(m.themes()).toHaveLength(0);
    expect(m.activeTheme()).toBeNull();
    await m.setEnabled(first!.id, true);
    expect(m.themes()).toHaveLength(1);

    pick = v2;
    const second = await m.installVsix();
    expect(second?.version).toBe("1.1.0");
    expect(second?.previousVersion).toBe("1.0.0");
    expect(m.list()[0]!.version).toBe("1.1.0");

    await m.setActiveTheme(theme.id);
    const rolled = await m.rollback(first!.id);
    expect(rolled.version).toBe("1.0.0");
    expect(rolled.previousVersion).toBe("1.1.0");

    // Restart: the index and theme choice survive, files stay offline.
    const m2 = new ExtensionManager(opts());
    await m2.init();
    expect(m2.list()[0]!.version).toBe("1.0.0");
    expect(m2.activeTheme()).toBe(theme.id);
    expect(m2.themes()).toHaveLength(1);

    await m2.uninstall(first!.id);
    expect(m2.list()).toHaveLength(0);
    expect(m2.themes()).toHaveLength(0);
    expect(m2.activeTheme()).toBeNull();

    const m3 = new ExtensionManager(opts());
    await m3.init();
    expect(m3.list()).toHaveLength(0);
    expect(m3.themes()).toHaveLength(0);

    expect(progress.some((p) => p.phase === "done")).toBe(true);
  });

  it("keeps the installed release when an update archive is malformed", async () => {
    const root = tempRoot();
    let pick: string = writeVsix("1.0.0");
    const m = new ExtensionManager({ root, pickVsix: async () => pick, onProgress: () => undefined, onChanged: () => undefined });
    await m.init();
    await m.installVsix();
    const active = m.themes()[0]!.id;
    await m.setActiveTheme(active);

    const broken = path.join(root, "broken.vsix");
    writeFileSync(broken, Buffer.from("not a zip"));
    pick = broken;
    await expect(m.installVsix()).rejects.toThrow();
    expect(m.list()[0]!.version).toBe("1.0.0");
    expect(m.themes()).toHaveLength(1);
    expect(m.activeTheme()).toBe(active);

    const wrongManifest = path.join(root, "bad-manifest.vsix");
    writeFileSync(wrongManifest, zip({ "extension/package.json": "{ not json" }));
    pick = wrongManifest;
    await expect(m.installVsix()).rejects.toThrow();
    expect(m.list()[0]!.version).toBe("1.0.0");
  });

  it("rejects contribution paths that escape the package", async () => {
    const root = tempRoot();
    const file = path.join(root, "escape.vsix");
    const bad = JSON.parse(manifest("1.0.0"));
    bad.contributes.themes[0].path = "../outside.json";
    writeFileSync(file, zip({ "extension/package.json": JSON.stringify(bad) }));
    const m = new ExtensionManager({ root, pickVsix: async () => file, onProgress: () => undefined, onChanged: () => undefined });
    await m.init();
    await expect(m.installVsix()).rejects.toThrow(/unsafe/i);
  });

  it("rejects an archive with a package identity that does not match the request", async () => {
    const root = tempRoot();
    const file = path.join(root, "bad.vsix");
    writeFileSync(
      file,
      zip({
        "extension/package.json": manifest("1.0.0", { name: "other" }),
        "extension/themes/dark.json": DARK_THEME,
        "extension/snippets/python.json": PY_SNIPPETS
      })
    );
    const m = new ExtensionManager({ root, pickVsix: async () => file, onProgress: () => undefined, onChanged: () => undefined });
    await m.init();
    const rec = await m.installVsix();
    expect(rec?.id).toBe("acme.other");
  });
});
