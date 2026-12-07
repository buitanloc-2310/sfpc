import { sendBrandedEmail } from "./email_html.js";

export async function handlePublicSubmission(request, env, kind) {
  const body = await request.json().catch(() => ({}));
  const name = String(body.name || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const note = String(body.note || body.message || "").trim();
  if (!name || !email.includes("@") || !note) {
    return Response.json({ error: "Vui lòng nhập đầy đủ thông tin bắt buộc." }, { status: 400 });
  }
  const refCode = (kind === "contact" ? "HT-" : "SFPC-") + Math.floor(100000 + Math.random() * 900000);
  await env.DB.prepare(
    "INSERT INTO crm_submissions (ref_code, kind, name, email, org, department, note) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(refCode, kind, name, email, String(body.org || ""), String(body.track || body.topic || ""), note).run();

  await sendBrandedEmail(env, {
    to: email,
    subject: `[SFPC] Đã tiếp nhận đăng ký / đề xuất (${refCode})`,
    heading: "Xác nhận tiếp nhận thông tin từ SFPC",
    bodyHtml: `<p>Chào <strong>${name}</strong>,</p><p>Câu lạc bộ Tâm lý Xã hội Sky First (SFPC – Thuộc Hệ sinh thái Sky First) đã tiếp nhận thông tin của bạn với mã hồ sơ <strong>${refCode}</strong>. Đầu mối phụ trách sẽ phản hồi qua email trong vòng 24–48 giờ làm việc.</p>`
  });

  return Response.json({ ok: true, refCode });
}

export async function handleAdminApi(request, env, admin, pathname) {
  if (pathname === "/api/admin/overview" && request.method === "GET") {
    const [inboxC, cmsC, crmC, taskC, maint] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) as c FROM anon_inbox_threads").first(),
      env.DB.prepare("SELECT COUNT(*) as c FROM cms_items").first(),
      env.DB.prepare("SELECT COUNT(*) as c FROM crm_submissions").first(),
      env.DB.prepare("SELECT COUNT(*) as c FROM tasks_8_depts").first(),
      env.DB.prepare("SELECT value FROM site_settings WHERE key = 'maintenance'").first()
    ]);
    return Response.json({
      inbox: inboxC?.c || 0,
      cms: cmsC?.c || 0,
      crm: crmC?.c || 0,
      tasks: taskC?.c || 0,
      maintenance: maint?.value === "true"
    });
  }

  if (pathname === "/api/admin/cms" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT * FROM cms_items ORDER BY id DESC LIMIT 100").all();
    return Response.json({ items: rows.results || [] });
  }

  if (pathname === "/api/admin/cms" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    if (/chắc chắn bạn bị|kê đơn|chữa khỏi hoàn toàn/i.test(String(b.body || ""))) {
      return Response.json({ error: "Bộ kiểm định học thuật chặn lưu nội dung mang tính chẩn đoán/kê đơn y khoa." }, { status: 400 });
    }
    const status = (admin.role === "chair" || admin.role === "academic") ? "Đã xuất bản" : "Chờ Hội đồng Kiểm định";
    await env.DB.prepare(
      "INSERT INTO cms_items (page_slug, display_mode, title, resource_url, citation, body, status, author_email) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(b.page_slug || "library", b.display_mode || "link", b.title || "", b.resource_url || "", b.citation || "", b.body || "", status, admin.email).run();
    await env.DB.prepare("INSERT INTO audit_logs (actor, action, detail) VALUES (?, ?, ?)")
      .bind(admin.name, "Lưu CMS", `${b.title} [${b.display_mode}]`).run();
    return Response.json({ ok: true, status });
  }

  if (pathname === "/api/admin/maintenance" && request.method === "POST") {
    const { enabled, message } = await request.json().catch(() => ({}));
    await env.DB.prepare("INSERT OR REPLACE INTO site_settings (key, value) VALUES ('maintenance', ?)").bind(enabled ? "true" : "false").run();
    if (message) {
      await env.DB.prepare("INSERT OR REPLACE INTO site_settings (key, value) VALUES ('maintenance_msg', ?)").bind(String(message)).run();
    }
    await env.DB.prepare("INSERT INTO audit_logs (actor, action, detail) VALUES (?, ?, ?)")
      .bind(admin.name, "Chế độ Bảo trì", enabled ? "Bật bảo trì" : "Mở lại website").run();
    return Response.json({ ok: true, maintenance: Boolean(enabled) });
  }

  if (pathname === "/api/admin/backup" && request.method === "GET") {
    const [cms, crm, tasks, rules, settings] = await Promise.all([
      env.DB.prepare("SELECT * FROM cms_items").all(),
      env.DB.prepare("SELECT * FROM crm_submissions").all(),
      env.DB.prepare("SELECT * FROM tasks_8_depts").all(),
      env.DB.prepare("SELECT * FROM owl_rules").all(),
      env.DB.prepare("SELECT * FROM site_settings").all()
    ]);
    await env.DB.prepare("INSERT INTO audit_logs (actor, action, detail) VALUES (?, ?, ?)")
      .bind(admin.name, "Sao lưu hệ thống", "Xuất gói JSON (không gồm nội dung thư ẩn danh)").run();
    return Response.json({ exported_at: new Date().toISOString(), cms: cms.results, crm: crm.results, tasks: tasks.results, owl_rules: rules.results, settings: settings.results });
  }

  if (pathname === "/api/admin/team" && request.method === "GET") {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS org_members (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, unit TEXT NOT NULL, role TEXT NOT NULL, pill_color TEXT NOT NULL DEFAULT 'pill-blue', photo_url TEXT DEFAULT '', email TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')))").run();
    const rows = await env.DB.prepare("SELECT * FROM org_members ORDER BY id DESC").all();
    return Response.json({ members: rows.results || [] });
  }

  if (pathname === "/api/admin/team" && request.method === "POST") {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS org_members (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, unit TEXT NOT NULL, role TEXT NOT NULL, pill_color TEXT NOT NULL DEFAULT 'pill-blue', photo_url TEXT DEFAULT '', email TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')))").run();
    const m = await request.json().catch(() => ({}));
    if (!m.name || !m.role) return Response.json({ error: "Thiếu họ tên hoặc chức vụ." }, { status: 400 });
    const res = await env.DB.prepare(
      "INSERT INTO org_members (name, unit, role, pill_color, photo_url, email) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(m.name.trim(), m.unit || "Ban Chủ nhiệm Câu lạc bộ", m.role.trim(), m.pill_color || "pill-blue", m.photo_url || "", m.email || "").run();
    return Response.json({ ok: true, id: res.meta?.last_row_id });
  }

  if (pathname.startsWith("/api/admin/team/") && request.method === "DELETE") {
    const id = pathname.split("/").pop();
    await env.DB.prepare("DELETE FROM org_members WHERE id = ?").bind(id).run();
    return Response.json({ ok: true });
  }

  if (pathname === "/api/admin/upload" && request.method === "POST") {
    if (!env.STORAGE) return Response.json({ error: "Chưa gắn R2 bucket." }, { status: 500 });
    const fd = await request.formData();
    const file = fd.get("file");
    if (!file || typeof file === "string") return Response.json({ error: "Thiếu tệp ảnh." }, { status: 400 });
    const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "");
    const key = `team/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    await env.STORAGE.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type || "image/png" } });
    return Response.json({ ok: true, url: `/api/media/${key}` });
  }

  return Response.json({ error: "Không tìm thấy endpoint quản trị." }, { status: 404 });
}
