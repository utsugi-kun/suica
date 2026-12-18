// Typed RPC client for the self-hosted Suica server.
// POSTs {action, args} to /actions and returns the typed response.
import type { Actions } from "../../server/src/actions";
type ActionsMap = typeof Actions;

export type ApiResponse<A, K extends keyof A> = A[K] extends { handler: (ctx: never, args: never) => Promise<infer R> } ? R : never;

export const api = new Proxy({}, {
  get(_t, prop: string) {
    return async (args: unknown = {}) => {
      const res = await fetch("/actions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: prop, args }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as { message?: string }).message || ("Request failed: " + res.status));
      return data;
    };
  },
}) as { [K in keyof ActionsMap]: (args: Parameters<ActionsMap[K]["handler"]>[1]) => ReturnType<ActionsMap[K]["handler"]> };
