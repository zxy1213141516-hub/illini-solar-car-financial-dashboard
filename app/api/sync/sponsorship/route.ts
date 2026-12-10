import { env } from "cloudflare:workers";
import { ingestSponsorships } from "../../../../server/sponsorship-sync.mjs";
export const dynamic = "force-dynamic";
export const POST = (request: Request) => ingestSponsorships(request, env);
