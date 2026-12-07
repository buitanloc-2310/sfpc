import { handleOwlExplain, handleAiHealth } from "./owl_ai.js";
import { requireAdmin, handleAuthStatus, handleFirstRunSetup, handleVerifyPin, handleLogin, handleRecover, handleLogout } from "./auth.js";
import { handleInboxSend, handleInboxLookup, handleInboxReply, handleInboxDelete } from "./inbox.js";
import { handlePublicBootstrap, handleNewsletterSubscribe, handlePublicFormSubmit, handlePublicSubmission, handleAdminApi } from "./cms.js";
import { render404Page, renderMaintenancePage, render403Page, render500Page } from "./error_pages.js";

export default {
  async fetch(request, env, ctx) {
    try {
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
    if (pathname === "/api/public/bootstrap" && request.method === "GET") return handlePublicBootstrap(env);
    if (pathname === "/api/public/newsletter" && request.method === "POST") return handleNewsletterSubscribe(request, env);
    if (pathname === "/api/public/form-submit" && request.method === "POST") return handlePublicFormSubmit(request, env);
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

    async function serveAdminHtml() {
      let target = new URL("/admin/index.html", url.origin).toString();
      let res = await env.ASSETS.fetch(new Request(target, { method: "GET" }));
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("Location");
        if (loc) res = await env.ASSETS.fetch(new Request(new URL(loc, url.origin).toString(), { method: "GET" }));
      }
      const h = new Headers(res.headers);
      h.set("Content-Type", "text/html; charset=UTF-8");
      h.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      h.set("Cache-Control", "no-store, no-cache, must-revalidate");
      return new Response(res.body, { status: res.status >= 300 && res.status < 400 ? 200 : res.status, headers: h });
    }

    // 4. Private Admin Route — NEVER affected by 503 maintenance; zero redirect loops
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
      return serveAdminHtml();
    }

    if (pathname === "/admin/login" || pathname === "/admin/login/") {
      const session = await requireAdmin(request, env);
      if (session) {
        return new Response(null, {
          status: 302,
          headers: { "Location": "/admin", "Cache-Control": "no-store" }
        });
      }
      return serveAdminHtml();
    }

    if (pathname.startsWith("/admin/")) {
      return new Response(null, { status: 302, headers: { "Location": "/admin", "Cache-Control": "no-store" } });
    }

    // 4b. Dedicated Branded Error & Maintenance Preview Routes
    if (pathname === "/404") {
      return new Response(render404Page("/404"), { status: 404, headers: { "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "no-store" } });
    }
    if (pathname === "/403") {
      return new Response(render403Page(), { status: 403, headers: { "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "no-store" } });
    }
    if (pathname === "/500") {
      return new Response(render500Page("SFPC-ERR-PREVIEW"), { status: 500, headers: { "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "no-store" } });
    }
    if (pathname === "/maintenance-preview") {
      let msg = "";
      let eta = "";
      if (env.DB) {
        try {
          const rows = await env.DB.prepare("SELECT key, value FROM sfpc_site_settings WHERE key IN ('maintenance_msg', 'maintenance_eta')").all();
          const map = Object.fromEntries((rows.results || []).map(r => [r.key, r.value]));
          msg = map.maintenance_msg || "";
          eta = map.maintenance_eta || "";
        } catch {}
      }
      return new Response(renderMaintenancePage(msg, eta), { status: 200, headers: { "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "no-store" } });
    }

    // 5. Maintenance Mode Check for Public Website (STRICTLY excludes /admin, /api, /assets)
    if (env.DB && !pathname.startsWith("/admin") && !pathname.startsWith("/api/") && !pathname.startsWith("/assets/") && pathname !== "/robots.txt" && pathname !== "/favicon.ico") {
      try {
        const rows = await env.DB.prepare("SELECT key, value FROM sfpc_site_settings WHERE key IN ('maintenance', 'maintenance_msg', 'maintenance_eta')").all();
        const map = Object.fromEntries((rows.results || []).map(r => [r.key, r.value]));
        if (map.maintenance === "true") {
          return new Response(renderMaintenancePage(map.maintenance_msg || "", map.maintenance_eta || ""), {
            status: 503,
            headers: {
              "Content-Type": "text/html; charset=UTF-8",
              "Retry-After": "3600",
              "Cache-Control": "no-store, no-cache, must-revalidate"
            }
          });
        }
      } catch {}
    }

    // 6. Serve Static Assets from public/ (resolve "/" -> "/index.html" because html_handling is "none")
    const assetTarget = pathname === "/" ? new Request(new URL("/index.html", url.origin).toString(), request) : request;
    const assetRes = await env.ASSETS.fetch(assetTarget);
    if (assetRes.status === 404 && !pathname.startsWith("/assets/")) {
      return new Response(render404Page(pathname), {
        status: 404,
        headers: {
          "Content-Type": "text/html; charset=UTF-8",
          "Cache-Control": "no-store"
        }
      });
    }
    return assetRes;
    } catch (err) {
      const errId = "SFPC-" + Date.now().toString(36).toUpperCase();
      if (new URL(request.url).pathname.startsWith("/api/")) {
        return Response.json({ error: "Lỗi máy chủ tạm thời (" + errId + ")." }, { status: 500 });
      }
      return new Response(render500Page(errId), {
        status: 500,
        headers: { "Content-Type": "text/html; charset=UTF-8", "Cache-Control": "no-store" }
      });
    }
  },

  // Weekly Sunday Cron (0 18 * * SUN): auto-purge expired anonymous inbox threads (30d) & stale AI cache (7d)
  async scheduled(_event, env) {
    if (!env.DB) return;
    await env.DB.prepare("DELETE FROM anon_inbox_threads WHERE expires_at <= datetime('now')").run();
    await env.DB.prepare("DELETE FROM owl_cache WHERE expires_at <= datetime('now')").run();
  }
};
