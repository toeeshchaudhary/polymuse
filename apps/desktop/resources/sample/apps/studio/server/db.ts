import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

// The same database the workflows' Data blocks use: Polymuse sets POLYMUSE_DB, a deploy sets
// DATA_DIR, and inside a Polymuse project it's <project>/.polymuse/data/app.db. Its tables are
// defined in the project's db/schema.sql (Polymuse applies it), so nothing is created here.
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectRoot = path.resolve(appRoot, "..", "..");
const file =
  process.env.POLYMUSE_DB ??
  (process.env.DATA_DIR
    ? path.join(path.resolve(process.env.DATA_DIR), "app.db")
    : existsSync(path.join(projectRoot, "polymuse.json"))
      ? path.join(projectRoot, ".polymuse", "data", "app.db")
      : path.join(appRoot, "data", "app.db"));
mkdirSync(path.dirname(file), { recursive: true });

export const db = new DatabaseSync(file);
db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
