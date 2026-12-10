import dashboard from "../dashboard.html?raw";
import { env } from "cloudflare:workers";
import { getChatGPTUser } from "./chatgpt-auth";
import { authorizeRecordedReader } from "../server/recorded-data.mjs";
import { recordedPage } from "../server/recorded-page.mjs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
  // Once recorded imports are enabled, this HTML route has the same explicit
  // reader check as the data route, independent of Site dispatch/service access.
  if (env.RECORDS_IMPORT_ENABLED === "true") {
    const denied = authorizeRecordedReader(request, env, await getChatGPTUser());
    if (denied) return denied;
    try {
      const active = await env.DB!.prepare("SELECT dataset FROM recorded_snapshots WHERE dataset=?").bind("recorded-v1").first();
      return new Response(active ? recordedPage(dashboard) : dashboard, {headers});
    } catch { return new Response("Financial data is temporarily unavailable.", {status:503,headers}); }
  }
  return new Response(dashboard, {headers});
}
