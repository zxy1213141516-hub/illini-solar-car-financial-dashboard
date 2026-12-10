import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../../chatgpt-auth";
import { readSponsorships } from "../../../server/sponsorship-sync.mjs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return readSponsorships(request, env, await getChatGPTUser());
}
