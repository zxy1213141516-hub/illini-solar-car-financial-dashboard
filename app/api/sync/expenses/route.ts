import { env } from "cloudflare:workers";
import { ingestExpenses } from "../../../../server/expense-sync.mjs";
export const dynamic = "force-dynamic";
export const POST = (request: Request) => ingestExpenses(request, env);
