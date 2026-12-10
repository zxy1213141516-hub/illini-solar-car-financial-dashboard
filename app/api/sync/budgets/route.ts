import { env } from "cloudflare:workers";
import { ingestBudgets } from "../../../../server/budget-sync.mjs";
export const dynamic = "force-dynamic";
export const POST = (request: Request) => ingestBudgets(request, env);
