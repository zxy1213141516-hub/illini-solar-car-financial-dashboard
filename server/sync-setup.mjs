// Owner-only credential handoff; separate from expense-reader permission.
export function isSetupOwner(user, env) {
  if (!user?.userId || typeof user.email !== "string") return false;
  const owners = (env.EXPENSES_SETUP_EMAILS || "").split(",").map(x => x.trim().toLowerCase()).filter(Boolean);
  return owners.includes(user.email.trim().toLowerCase());
}
const headers = {
  "Cache-Control": "private, no-store, max-age=0",
  "Pragma": "no-cache",
  "Vary": "Cookie",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
export function copySyncKey(request, env, user) {
  const reply = (body, status) => Response.json(body, { status, headers });
  if (request.method !== "POST") return reply({ error: "Method not allowed." }, 405);
  if (!user?.userId) return reply({ error: "Sign-in required." }, 401);
  if (!isSetupOwner(user, env)) return reply({ error: "Owner setup permission required." }, 403);
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("content-type") !== "application/json" ||
      (request.headers.get("sec-fetch-site") && request.headers.get("sec-fetch-site") !== "same-origin")) {
    return reply({ error: "Same-origin setup request required." }, 403);
  }
  if (typeof env.EXPENSES_SYNC_SECRET !== "string" || env.EXPENSES_SYNC_SECRET.length < 43) {
    return reply({ error: "Synchronization key has not been configured." }, 503);
  }
  return reply({ secret: env.EXPENSES_SYNC_SECRET }, 200);
}

// Separate owner-only copy action for private Site service access.
export async function copySiteAccess(request, env, user) {
  const authorized = copySyncKey(request, env, user);
  if (!authorized.ok) return authorized;
  if (typeof env.RECORDS_SITE_ACCESS_TOKEN !== "string" || !env.RECORDS_SITE_ACCESS_TOKEN) {
    return Response.json({error:"Private Site service access is not configured."},{status:503,headers});
  }
  return Response.json({secret:env.RECORDS_SITE_ACCESS_TOKEN},{headers});
}
