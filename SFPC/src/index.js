import { handleOwlExplain, handleAiHealth } from "./owl_ai.js";
import { requireAdmin, handleAuthStatus, handleFirstRunSetup, handleVerifyPin, handleLogin, handleRecover, handleLogout } from "./auth.js";
import { handleInboxSend, handleInboxLookup, handleInboxReply, handleInboxDelete } from "./inbox.js";
import { handlePublicSubmission, handleAdminApi } from "./cms.js";

function maintenanceHtml(msg) {
  return `<!DOCTYPE html><html lang="vi"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>SFPC Đang Bảo Trì</title>
  <style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f4f7fb;font-family:sans-serif;color:#10203a;padding:24px;}
  .box{max-width:520px;background:#fff;border:1px solid #d6e2f0;border-radius:16px;padding:34px;text-align:center;}
  h1{font-family:'Times New Roman',serif;color:#0b4aa2;margin:0 0 12px;}p{color:#394d6c;line-height:1.7;}</style></head>
  <body><div class="box"><h1>SFPC – Bảo trì nâng cấp hệ thống</h1><p>${msg}</p>
  <p style="font-size:13px;color:#5d7290;">Liên hệ: <strong>sfpc@skyfirst.io.vn</strong> &bull; Khẩn cấp Trẻ em: <strong>111</strong> &bull; Người lớn (BLGĐ): <strong>117</strong> &bull; Cấp cứu: <strong>115</strong>.</p></div></body></html>`;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    // 1. Public APIs
    if (pathname === "/api/ai-health" && request.method === "GET") return handleAiHealth(env);
    if (pathname === "/api/owl-explain" && request.method === "POST") {
      if (env.DB && ctx) {
        ctx.waitUntil(Promise.all([
          env.DB.prepare("DELETE FROM anon_inbox_threads WHERE expires_at <= datetime('now')").run().catch(() => {}),
          env.DB.prepare("DELETE FROM owl_cache WHERE expires_at <= datetime('now')").run().catch(() => {})
        ]));
      }
      return handleOwlExplain(request, env);
    }
    if (pathname === "/api/inbox/send" && request.method === "POST") return handleInboxSend(request, env);
    if (pathname === "/api/inbox/lookup" && request.method === "POST") return handleInboxLookup(request, env);
    if (pathname === "/api/inbox/reply" && request.method === "POST") return handleInboxReply(request, env, false);
    if (pathname === "/api/inbox/delete" && request.method === "POST") return handleInboxDelete(request, env);
    if (pathname === "/api/public/join" && request.method === "POST") return handlePublicSubmission(request, env, "join");
    if (pathname === "/api/public/contact" && request.method === "POST") return handlePublicSubmission(request, env, "contact");
    if (pathname === "/api/public/team" && request.method === "GET") {
      try {
        await env.DB.prepare("CREATE TABLE IF NOT EXISTS org_members (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, unit TEXT NOT NULL, role TEXT NOT NULL, pill_color TEXT NOT NULL DEFAULT 'pill-blue', photo_url TEXT DEFAULT '', email TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')))").run();
        const rows = await env.DB.prepare("SELECT id, name, unit, role, pill_color, photo_url FROM org_members ORDER BY id DESC").all();
        return Response.json({ members: rows.results || [] });
      } catch { return Response.json({ members: [] }); }
    }
    if (pathname.startsWith("/api/media/") && request.method === "GET" && env.STORAGE) {
      const key = pathname.replace("/api/media/", "");
      const obj = await env.STORAGE.get(key);
      if (!obj) return new Response("Not found", { status: 404 });
      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set("Cache-Control", "public, max-age=86400");
      return new Response(obj.body, { headers });
    }

    // 2. Auth APIs
    if (pathname === "/api/auth/status" && request.method === "GET") return handleAuthStatus(request, env);
    if (pathname === "/api/auth/setup" && request.method === "POST") return handleFirstRunSetup(request, env);
    if (pathname === "/api/auth/verify-pin" && request.method === "POST") return handleVerifyPin(request, env);
    if (pathname === "/api/auth/login" && request.method === "POST") return handleLogin(request, env);
    if (pathname === "/api/auth/recover" && request.method === "POST") return handleRecover(request, env);
    if (pathname === "/api/auth/logout" && request.method === "POST") return handleLogout();

    // 3. Protected Admin APIs
    if (pathname.startsWith("/api/admin/")) {
      const admin = await requireAdmin(request, env);
      if (!admin) return Response.json({ error: "Yêu cầu xác thực quản trị viên." }, { status: 401 });
      if (pathname === "/api/admin/inbox/reply" && request.method === "POST") return handleInboxReply(request, env, true);
      return handleAdminApi(request, env, admin, pathname);
    }

    // 4. Private Admin Route — Unauthenticated /admin auto-redirects 302 to /admin/login (PIN 6-digit -> Login)
    if (pathname === "/admin" || pathname === "/admin/" || pathname === "/admin/index.html") {
      const session = await requireAdmin(request, env);
      if (!session) {
        return new Response(null, {
          status: 302,
          headers: {
            "Location": "/admin/login",
            "X-Robots-Tag": "noindex, nofollow, noarchive",
            "Cache-Control": "no-store"
          }
        });
      }
      const adminUrl = new URL("/admin/index.html", url.origin);
      const assetRes = await env.ASSETS.fetch(new Request(adminUrl, request));
      const h = new Headers(assetRes.headers);
      h.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      h.set("Cache-Control", "no-store, no-cache, must-revalidate");
      return new Response(assetRes.body, { status: assetRes.status, headers: h });
    }

    if (pathname === "/admin/login" || pathname === "/admin/login/") {
      const session = await requireAdmin(request, env);
      if (session) {
        return new Response(null, {
          status: 302,
          headers: { "Location": "/admin", "Cache-Control": "no-store" }
        });
      }
      const adminUrl = new URL("/admin/index.html", url.origin);
      const assetRes = await env.ASSETS.fetch(new Request(adminUrl, request));
      const h = new Headers(assetRes.headers);
      h.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      h.set("Cache-Control", "no-store, no-cache, must-revalidate");
      return new Response(assetRes.body, { status: assetRes.status, headers: h });
    }

    // 5. Maintenance Mode Check for Public Website
    if (env.DB && !pathname.startsWith("/assets/")) {
      try {
        const m = await env.DB.prepare("SELECT value FROM site_settings WHERE key = 'maintenance'").first();
        if (m && m.value === "true") {
          const msgRow = await env.DB.prepare("SELECT value FROM site_settings WHERE key = 'maintenance_msg'").first();
          return new Response(maintenanceHtml(msgRow?.value || "Hệ thống đang bảo trì nâng cấp định kỳ."), {
            status: 503,
            headers: { "Content-Type": "text/html; charset=UTF-8" }
          });
        }
      } catch {}
    }

    // 6. Serve Static Assets from public/
    return env.ASSETS.fetch(request);
  },

  // Weekly Sunday Cron (0 18 * * SUN): auto-purge expired anonymous inbox threads (30d) & stale AI cache (7d)
  async scheduled(_event, env) {
    if (!env.DB) return;
    await env.DB.prepare("DELETE FROM anon_inbox_threads WHERE expires_at <= datetime('now')").run();
    await env.DB.prepare("DELETE FROM owl_cache WHERE expires_at <= datetime('now')").run();
  }
};
