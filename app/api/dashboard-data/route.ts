import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../../chatgpt-auth";
import { readDashboardData } from "../../../server/dashboard-data.mjs";
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  return readDashboardData(request, env, await getChatGPTUser());
}
