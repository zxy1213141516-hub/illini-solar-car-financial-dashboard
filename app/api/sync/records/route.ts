import { env } from "cloudflare:workers";
import { ingestRecorded } from "../../../../server/recorded-data.mjs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return ingestRecorded(request, env);
}
