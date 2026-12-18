// Minimal local replacement for the hosted space SDK surface Suica uses:
// defineAction + zod schemas + a request context with db/blobs.
import { z } from "zod";
import type { BunSQLiteDatabase } from "drizzle-orm/bun-sqlite";
export { z };

export interface Ctx {
  db<T extends Record<string, unknown> = Record<string, unknown>>(): BunSQLiteDatabase<T>;
  blobs: {
    put(key: string, bytes: Uint8Array, opts?: { contentType?: string }): Promise<void>;
    getUrl(key: string): Promise<string>;
    delete(key: string): Promise<void>;
    // Byte size of a stored blob, or null when missing. Used to enforce the
    // admin chapter-total-size limit server-side at chapter creation.
    size?(key: string): Promise<number | null>;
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
