import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../../../chatgpt-auth";
import { copySyncKey } from "../../../../server/sync-setup.mjs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return copySyncKey(request, env, await getChatGPTUser());
}
