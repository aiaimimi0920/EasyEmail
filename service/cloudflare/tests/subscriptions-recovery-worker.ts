import worker from "../src/worker";
import type { Env } from "../src/contracts";
import { configureImapFixture } from "./normal-imap-transport-fixture";

// Only the isolated browser harness builds this entry; production has no fault endpoint.
export default {
  async fetch(request: Request, env: Env & { TEST_SUBSCRIPTION_READS: string; TEST_IMAP_FIXTURE?: string }) {
    if (env.TEST_IMAP_FIXTURE) configureImapFixture(env.TEST_IMAP_FIXTURE, true);
    const url = new URL(request.url);
    if (request.method === "GET" && /^\/api\/v1\/(?:normal-)?subscriptions(?:\/|\?|$)/.test(url.pathname)) {
      const response = await fetch(env.TEST_SUBSCRIPTION_READS, { method: "POST", body: request.url });
      if (!response.ok) throw new Error("Subscription fault service failed");
      const fault = await response.json() as { status?: number; body?: unknown };
      if (fault.status) return Response.json(fault.body, { status: fault.status });
    }
    return worker.fetch(request, env);
  },
};
