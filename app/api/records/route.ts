import { env } from "cloudflare:workers";
import { readRecorded } from "../../../server/recorded-data.mjs";
import { getChatGPTUser } from "../../../app/chatgpt-auth";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return readRecorded(request, env, await getChatGPTUser());
}
