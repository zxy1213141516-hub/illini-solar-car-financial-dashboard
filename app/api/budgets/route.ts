import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../../chatgpt-auth";
import { readBudgets } from "../../../server/budget-sync.mjs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return readBudgets(request, env, await getChatGPTUser());
}
