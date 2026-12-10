(() => {
  "use strict";
  const copy = document.getElementById("copy");
  const status = document.getElementById("status");
  document.querySelectorAll("[data-copy]").forEach(copy => copy.addEventListener("click", async () => {
    copy.disabled = true;
    try {
      const r = await fetch(copy.dataset.copy === "access" ? "/api/sync/site-access" : "/api/sync/setup-key", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: "{}",
      });
      if (!r.ok) {
        status.textContent = r.status === 401 ? "Sign in again and reopen this page." :
          r.status === 403 ? "This account does not have setup permission." : "Credential unavailable. Contact the site owner.";
        return;
      }
      const data = await r.json();
      if (typeof data.secret !== "string" || data.secret.length < 43) throw new Error("Invalid result");
      try {
        await navigator.clipboard.writeText(data.secret);
        status.textContent = "Copied. Save this in Apps Script Properties as " + (copy.dataset.copy === "access" ? "DASHBOARD_SITE_ACCESS_TOKEN" : "DASHBOARD_SYNC_SECRET") + ". Do not share it in messages.";
      } catch {
        const input = document.getElementById("key");
        input.value = data.secret;
        document.getElementById("fallback").hidden = false;
        status.textContent = "Copy below and paste only into Apps Script Properties.";
      }
      data.secret = "";
    } catch { status.textContent = "Connection failed. Please try again."; }
    finally { copy.disabled = false; }
  }));
  document.getElementById("select").addEventListener("click", () => {
    const input = document.getElementById("key");
    input.type = "text"; input.focus(); input.select();
  });
  window.addEventListener("pagehide", () => { document.getElementById("key").value = ""; });
})();
