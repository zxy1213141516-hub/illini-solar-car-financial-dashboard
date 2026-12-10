import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../../../chatgpt-auth";
import { copySiteAccess } from "../../../../server/sync-setup.mjs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return copySiteAccess(request, env, await getChatGPTUser());
}
