import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../../chatgpt-auth";
import { readExpenses } from "../../../server/expense-sync.mjs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return readExpenses(request, env, await getChatGPTUser());
}
