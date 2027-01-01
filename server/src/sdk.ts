// Minimal local replacement for the hosted space SDK surface Suica uses:
// defineAction + zod schemas + a request context with db/blobs.
import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
import type { StorageConfig, StorageTestResult } from "./storage";
export { z };
export type { StorageConfig, StorageTestResult };

export interface BlobPutResult {
  // Value to store in the DB: the public URL for cloud objects, the plain
  // blob key for local ones.
  stored: string;
  provider: "local" | "s3" | "bunny";
  // Honest note when cloud was expected but the upload fell back to local.
  note?: string;
}

export interface Ctx {
  // Client IP for auth rate limiting (server requestIP; absent in tests).
  ip?: string;
  // Cookie ikatan login Google web (HttpOnly suica_google_bind):
  // kode Google hanya bisa ditukar browser yang memulai flow.
  googleBind?: string;
  // Origin publik request dari Host/X-Forwarded-Host. TIDAK dipakai
  // untuk link email/Google (itu hanya Site URL admin, fail-closed);
  // dipertahankan untuk paritas bentuk Ctx.
  origin?: string;
  db<T extends Record<string, unknown> = Record<string, unknown>>(): BunSQLiteDatabase<T>;
  blobs: {
    put(key: string, bytes: Uint8Array, opts?: { contentType?: string }): Promise<BlobPutResult>;
    getUrl(stored: string): Promise<string>;
    delete(stored: string): Promise<void>;
    // Byte size of a stored blob, or null when missing. Used to enforce the
    // admin chapter-total-size limit server-side at chapter creation.
    size?(stored: string): Promise<number | null>;
    // --- cloud storage admin (Admin Dashboard > Storage) ---
    storageConfig(): StorageConfig;
    storageTest(provider: "s3" | "bunny", overrides?: Record<string, string>): Promise<StorageTestResult>;
    // Upload to the active cloud provider only (throws, never falls back).
    // Used by migration; returns the public URL.
    putCloud(key: string, bytes: Uint8Array, contentType?: string): Promise<string>;
    readLocal(key: string): Promise<Uint8Array | null>;
    deleteLocal(key: string): Promise<void>;
    verifyPublicUrl(url: string): Promise<boolean>;
  };
  invalidateQueries(): void;
}

export interface ActionDef<Req extends z.ZodTypeAny = z.ZodTypeAny, Res extends z.ZodTypeAny = z.ZodTypeAny> {
  description?: string;
  request: Req;
  response: Res;
  handler: (ctx: Ctx, args: z.infer<Req>) => Promise<z.infer<Res>>;
}

export function defineAction<Req extends z.ZodTypeAny, Res extends z.ZodTypeAny>(def: ActionDef<Req, Res>): ActionDef<Req, Res> {
  return def;
}

export type ActionsModule = Record<string, ActionDef<any, any>>;
