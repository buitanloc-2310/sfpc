import { sendBrandedEmail } from "./email_html.js";
import { pbkdf2Hash, randomHex } from "./crypto.js";
import { listAdminInboxThreads } from "./inbox.js";

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

async function ensureCmsTables(env) {
  if (!env.DB) return;
  try {
    await env.DB.batch([
      env.DB.prepare("CREATE TABLE IF NOT EXISTS sfpc_site_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS sfpc_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, section TEXT NOT NULL DEFAULT 'news', category TEXT NOT NULL DEFAULT 'Tin tức', title TEXT NOT NULL, summary TEXT DEFAULT '', body TEXT NOT NULL DEFAULT '', citation TEXT DEFAULT '', cover_url TEXT DEFAULT '', display_mode TEXT NOT NULL DEFAULT 'article', resource_url TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'published', author_name TEXT DEFAULT 'Ban Biên tập SFPC', created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS sfpc_forms (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL, description TEXT DEFAULT '', fields_json TEXT NOT NULL DEFAULT '[]', is_open INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS sfpc_form_responses (id INTEGER PRIMARY KEY AUTOINCREMENT, form_id INTEGER NOT NULL, form_title TEXT NOT NULL, submitter_name TEXT DEFAULT '', submitter_email TEXT DEFAULT '', answers_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS sfpc_newsletter (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, name TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS org_members (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, unit TEXT NOT NULL, role TEXT NOT NULL, pill_color TEXT NOT NULL DEFAULT 'pill-blue', photo_url TEXT DEFAULT '', email TEXT DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS tasks_8_depts (id INTEGER PRIMARY KEY AUTOINCREMENT, department TEXT NOT NULL, title TEXT NOT NULL, assignee TEXT DEFAULT '', due_date TEXT DEFAULT '', draft_url TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'Đang thực hiện', updated_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS crm_submissions (id INTEGER PRIMARY KEY AUTOINCREMENT, ref_code TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, org TEXT DEFAULT '', department TEXT DEFAULT '', note TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Mới tiếp nhận', created_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS owl_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, keyword TEXT NOT NULL UNIQUE, title TEXT NOT NULL, explanation TEXT NOT NULL, tip TEXT DEFAULT '', updated_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS email_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, recipient TEXT NOT NULL, subject TEXT NOT NULL, status TEXT NOT NULL, provider TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))")
    ]);
  } catch {}
}

async function getSettingsMap(env, keys) {
  if (!env.DB) return {};
  try {
    const placeholders = keys.map(() => "?").join(",");
    const rows = await env.DB.prepare(`SELECT key, value FROM sfpc_site_settings WHERE key IN (${placeholders})`).bind(...keys).all();
    return Object.fromEntries((rows.results || []).map(r => [r.key, r.value]));
  } catch {
    return {};
  }
}

async function setSetting(env, key, value) {
  await env.DB.prepare("INSERT OR REPLACE INTO sfpc_site_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))")
    .bind(key, typeof value === "string" ? value : JSON.stringify(value)).run();
}

function safeJson(raw, fallback) {
  try { return JSON.parse(raw); } catch { return fallback; }
}

async function writeAudit(env, actor, action, detail) {
  try {
    await env.DB.prepare("INSERT INTO audit_logs (actor, action, detail) VALUES (?, ?, ?)")
      .bind(actor || "Quản trị viên", action, detail).run();
  } catch {}
}

export async function handlePublicBootstrap(env) {
  await ensureCmsTables(env);
  try {
    const [settings, postsRes, formsRes, teamRes, rulesRes] = await Promise.all([
      getSettingsMap(env, ["owl_config", "recruitment_config", "legal_config", "crisis_directory"]),
      env.DB.prepare("SELECT id, slug, section, category, title, summary, body, citation, cover_url, display_mode, resource_url, author_name, created_at FROM sfpc_posts WHERE status = 'published' ORDER BY id DESC LIMIT 100").all(),
      env.DB.prepare("SELECT id, slug, title, description, fields_json, is_open, created_at FROM sfpc_forms WHERE is_open = 1 ORDER BY id DESC LIMIT 30").all(),
      env.DB.prepare("SELECT id, name, unit, role, pill_color, photo_url FROM org_members ORDER BY id DESC").all(),
      env.DB.prepare("SELECT id, keyword, title, explanation, tip FROM owl_rules ORDER BY id DESC LIMIT 100").all()
    ]);

    return new Response(JSON.stringify({
      owlConfig: safeJson(settings.owl_config, { enabled: true, maxWords: 30, defaultCursorMode: "both", aiPriority: "gemini_first" }),
      recruitment: safeJson(settings.recruitment_config, {
        isOpen: true,
        headline: "Đợt tuyển Thành viên 8 Ban & Cộng tác viên SFPC 2026",
        deadline: "30/12/2026",
        openTracks: [
          "Ban Nghiên cứu và Học thuật",
          "Ban Giáo dục và Cộng đồng",
          "Ban Truyền thông Khoa học",
          "Ban Tổ chức, Nhân sự và Đối ngoại",
          "Ban Đào tạo và Phát triển năng lực",
          "Ban Khảo sát và Phân tích dữ liệu",
          "Ban Bảo vệ và An toàn Cộng đồng",
          "Ban Phát triển Dự án và Hợp tác Học thuật"
        ]
      }),
      legal: safeJson(settings.legal_config, null),
      crisisDirectory: safeJson(settings.crisis_directory, null),
      posts: postsRes.results || [],
      forms: (formsRes.results || []).map(f => ({ ...f, fields: safeJson(f.fields_json, []) })),
      team: teamRes.results || [],
      owlRules: rulesRes.results || []
    }), {
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
    });
  } catch (err) {
    return Response.json({ posts: [], forms: [], team: [], owlRules: [], error: err?.message });
  }
}

export async function handleNewsletterSubscribe(request, env) {
  await ensureCmsTables(env);
  const body = await request.json().catch(() => ({}));
  const email = String(body.email || "").trim().toLowerCase();
  const name = String(body.name || "").trim();
  if (!email || !email.includes("@") || !email.includes(".")) {
    return Response.json({ error: "Vui lòng nhập địa chỉ email hợp lệ." }, { status: 400 });
  }
  await env.DB.prepare("INSERT OR REPLACE INTO sfpc_newsletter (email, name, status) VALUES (?, ?, 'active')")
    .bind(email, name).run();

  const mailRes = await sendBrandedEmail(env, {
    to: email,
    subject: "[SFPC] Chào mừng bạn đăng ký Bản tin Tâm lý Xã hội Sky First",
    heading: "Đăng ký nhận Bản tin Học thuật SFPC thành công",
    bodyHtml: `<p>Chào <strong>${escHtml(name || "bạn")}</strong>,</p>
      <p>Cảm ơn bạn đã đăng ký nhận Bản tin khoa học định kỳ từ <strong>Câu lạc bộ Tâm lý Xã hội Sky First (SFPC – Thuộc Hệ sinh thái Sky First)</strong>.</p>
      <p>Định kỳ hàng tháng, bạn sẽ nhận được tóm tắt các chuyên đề tâm lý học đường, an toàn số, nghiên cứu thực chứng và lịch sinh hoạt cộng đồng mới nhất.</p>`,
    note: "Email này được gửi tự động từ cổng sfpc.skyfirst.io.vn. Mọi phản hồi xin gửi về sfpc@skyfirst.io.vn."
  });
  return Response.json({ ok: true, emailStatus: mailRes.status });
}

export async function handlePublicFormSubmit(request, env) {
  await ensureCmsTables(env);
  const body = await request.json().catch(() => ({}));
  const formId = Number(body.form_id || 0);
  const answers = body.answers || {};
  const submitterName = String(body.name || answers["Họ và tên"] || "").trim();
  const submitterEmail = String(body.email || answers["Email"] || "").trim().toLowerCase();
  if (!formId) return Response.json({ error: "Thiếu mã biểu mẫu." }, { status: 400 });

  const form = await env.DB.prepare("SELECT id, title, is_open FROM sfpc_forms WHERE id = ?").bind(formId).first();
  if (!form || !form.is_open) return Response.json({ error: "Biểu mẫu này hiện đã đóng tiếp nhận." }, { status: 404 });

  await env.DB.prepare(
    "INSERT INTO sfpc_form_responses (form_id, form_title, submitter_name, submitter_email, answers_json) VALUES (?, ?, ?, ?, ?)"
  ).bind(form.id, form.title, submitterName, submitterEmail, JSON.stringify(answers)).run();

  if (submitterEmail && submitterEmail.includes("@")) {
    await sendBrandedEmail(env, {
      to: submitterEmail,
      subject: `[SFPC] Đã ghi nhận phản hồi biểu mẫu: ${form.title}`,
      heading: "Xác nhận gửi biểu mẫu thành công",
      bodyHtml: `<p>Chào <strong>${escHtml(submitterName || "bạn")}</strong>,</p>
        <p>SFPC đã tiếp nhận đầy đủ câu trả lời của bạn cho biểu mẫu <strong>${escHtml(form.title)}</strong>. Cảm ơn bạn đã đồng hành cùng các hoạt động nghiên cứu &amp; cộng đồng của Câu lạc bộ.</p>`
    });
  }
  return Response.json({ ok: true });
}

export async function handlePublicSubmission(request, env, kind) {
  await ensureCmsTables(env);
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
    bodyHtml: `<p>Chào <strong>${escHtml(name)}</strong>,</p><p>Câu lạc bộ Tâm lý Xã hội Sky First (SFPC – Thuộc Hệ sinh thái Sky First) đã tiếp nhận thông tin của bạn với mã hồ sơ <strong>${refCode}</strong>. Đầu mối phụ trách sẽ phản hồi qua email trong vòng 24–48 giờ làm việc.</p>`
  });

  return Response.json({ ok: true, refCode });
}

export async function handleAdminApi(request, env, admin, pathname) {
  await ensureCmsTables(env);

  if (pathname === "/api/admin/overview" && request.method === "GET") {
    const [inboxC, postC, crmC, taskC, newsC, formC, settings] = await Promise.all([
      env.DB.prepare("SELECT COUNT(*) as c FROM anon_inbox_threads").first().catch(() => ({ c: 0 })),
      env.DB.prepare("SELECT COUNT(*) as c FROM sfpc_posts").first().catch(() => ({ c: 0 })),
      env.DB.prepare("SELECT COUNT(*) as c FROM crm_submissions").first().catch(() => ({ c: 0 })),
      env.DB.prepare("SELECT COUNT(*) as c FROM tasks_8_depts").first().catch(() => ({ c: 0 })),
      env.DB.prepare("SELECT COUNT(*) as c FROM sfpc_newsletter").first().catch(() => ({ c: 0 })),
      env.DB.prepare("SELECT COUNT(*) as c FROM sfpc_forms").first().catch(() => ({ c: 0 })),
      getSettingsMap(env, ["maintenance"])
    ]);
    return Response.json({
      inbox: inboxC?.c || 0,
      cms: postC?.c || 0,
      crm: crmC?.c || 0,
      tasks: taskC?.c || 0,
      newsletter: newsC?.c || 0,
      forms: formC?.c || 0,
      maintenance: settings.maintenance === "true"
    });
  }

  // Super CMS Posts
  if (pathname === "/api/admin/posts" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT * FROM sfpc_posts ORDER BY id DESC LIMIT 150").all();
    return Response.json({ posts: rows.results || [] });
  }
  if (pathname === "/api/admin/posts" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    if (!b.title || (!b.body && !b.resource_url)) {
      return Response.json({ error: "Vui lòng nhập tiêu đề và nội dung hoặc đường dẫn tài liệu." }, { status: 400 });
    }
    if (/chắc chắn bạn bị|kê đơn|chữa khỏi hoàn toàn/i.test(String(b.body || ""))) {
      return Response.json({ error: "Bộ kiểm định học thuật chặn lưu nội dung mang tính chẩn đoán/kê đơn y khoa." }, { status: 400 });
    }
    const status = b.status === "draft" ? "draft" : "published";
    if (b.id) {
      await env.DB.prepare(
        "UPDATE sfpc_posts SET section=?, category=?, title=?, summary=?, body=?, citation=?, cover_url=?, display_mode=?, resource_url=?, status=?, updated_at=datetime('now') WHERE id=?"
      ).bind(b.section || "news", b.category || "Tin tức", b.title.trim(), b.summary || "", b.body || "", b.citation || "", b.cover_url || "", b.display_mode || "article", b.resource_url || "", status, b.id).run();
      await writeAudit(env, admin.name, "Cập nhật bài viết CMS", b.title);
      return Response.json({ ok: true, id: b.id, status });
    }
    const slug = "post-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
    const res = await env.DB.prepare(
      "INSERT INTO sfpc_posts (slug, section, category, title, summary, body, citation, cover_url, display_mode, resource_url, status, author_name) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(slug, b.section || "news", b.category || "Tin tức", b.title.trim(), b.summary || "", b.body || "", b.citation || "", b.cover_url || "", b.display_mode || "article", b.resource_url || "", status, admin.name).run();
    await writeAudit(env, admin.name, "Đăng bài viết CMS", `${b.title} (${b.section || "news"})`);
    return Response.json({ ok: true, id: res.meta?.last_row_id, slug, status });
  }
  if (pathname.startsWith("/api/admin/posts/") && request.method === "DELETE") {
    const id = pathname.split("/").pop();
    await env.DB.prepare("DELETE FROM sfpc_posts WHERE id = ?").bind(id).run();
    await writeAudit(env, admin.name, "Xóa bài viết CMS", `ID ${id}`);
    return Response.json({ ok: true });
  }

  // Tasks (8 Ban)
  if (pathname === "/api/admin/tasks" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT * FROM tasks_8_depts ORDER BY id DESC LIMIT 150").all();
    return Response.json({ tasks: rows.results || [] });
  }
  if (pathname === "/api/admin/tasks" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    if (b.id && b.statusOnly) {
      await env.DB.prepare("UPDATE tasks_8_depts SET status = ?, updated_at = datetime('now') WHERE id = ?").bind(b.status || "Hoàn thành", b.id).run();
      return Response.json({ ok: true });
    }
    if (!b.title || !b.department) return Response.json({ error: "Thiếu tên đầu việc hoặc Ban phụ trách." }, { status: 400 });
    const res = await env.DB.prepare(
      "INSERT INTO tasks_8_depts (department, title, assignee, due_date, draft_url, status) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(b.department, b.title.trim(), b.assignee || "", b.due_date || "", b.draft_url || "", b.status || "Đang thực hiện").run();
    await writeAudit(env, admin.name, "Giao/Nộp đầu việc", `${b.title} (${b.department})`);
    return Response.json({ ok: true, id: res.meta?.last_row_id });
  }
  if (pathname.startsWith("/api/admin/tasks/") && request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM tasks_8_depts WHERE id = ?").bind(pathname.split("/").pop()).run();
    return Response.json({ ok: true });
  }

  // Owl AI & Cursor Config + Rules
  if (pathname === "/api/admin/owl" && request.method === "GET") {
    const [settings, rules] = await Promise.all([
      getSettingsMap(env, ["owl_config"]),
      env.DB.prepare("SELECT * FROM owl_rules ORDER BY id DESC").all()
    ]);
    return Response.json({
      config: safeJson(settings.owl_config, { enabled: true, maxWords: 30, defaultCursorMode: "both", aiPriority: "gemini_first" }),
      rules: rules.results || []
    });
  }
  if (pathname === "/api/admin/owl" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    if (b.config) {
      await setSetting(env, "owl_config", b.config);
      await writeAudit(env, admin.name, "Cập nhật cấu hình Cú & Chuột", `Mode: ${b.config.defaultCursorMode}, MaxWords: ${b.config.maxWords}`);
    }
    if (b.rule && b.rule.keyword && b.rule.explanation) {
      await env.DB.prepare(
        "INSERT OR REPLACE INTO owl_rules (keyword, title, explanation, tip, updated_at) VALUES (?, ?, ?, ?, datetime('now'))"
      ).bind(b.rule.keyword.trim().toLowerCase(), b.rule.title || b.rule.keyword.trim(), b.rule.explanation.trim(), b.rule.tip || "").run();
      await writeAudit(env, admin.name, "Thêm luật Cú Tri Thức", b.rule.keyword.trim());
    }
    return Response.json({ ok: true });
  }
  if (pathname.startsWith("/api/admin/owl/") && request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM owl_rules WHERE id = ?").bind(pathname.split("/").pop()).run();
    return Response.json({ ok: true });
  }

  // Form Builder
  if (pathname === "/api/admin/forms" && request.method === "GET") {
    const [forms, responses] = await Promise.all([
      env.DB.prepare("SELECT * FROM sfpc_forms ORDER BY id DESC").all(),
      env.DB.prepare("SELECT * FROM sfpc_form_responses ORDER BY id DESC LIMIT 200").all()
    ]);
    return Response.json({
      forms: (forms.results || []).map(f => ({ ...f, fields: safeJson(f.fields_json, []) })),
      responses: (responses.results || []).map(r => ({ ...r, answers: safeJson(r.answers_json, {}) }))
    });
  }
  if (pathname === "/api/admin/forms" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    if (b.toggleId) {
      await env.DB.prepare("UPDATE sfpc_forms SET is_open = ? WHERE id = ?").bind(b.is_open ? 1 : 0, b.toggleId).run();
      return Response.json({ ok: true });
    }
    if (!b.title || !Array.isArray(b.fields) || !b.fields.length) {
      return Response.json({ error: "Vui lòng nhập tiêu đề biểu mẫu và ít nhất 1 câu hỏi." }, { status: 400 });
    }
    const slug = "form-" + Date.now().toString(36);
    const res = await env.DB.prepare(
      "INSERT INTO sfpc_forms (slug, title, description, fields_json, is_open) VALUES (?, ?, ?, ?, 1)"
    ).bind(slug, b.title.trim(), b.description || "", JSON.stringify(b.fields)).run();
    await writeAudit(env, admin.name, "Tạo biểu mẫu Form Builder", b.title.trim());
    return Response.json({ ok: true, id: res.meta?.last_row_id, slug });
  }
  if (pathname.startsWith("/api/admin/forms/") && request.method === "DELETE") {
    const id = pathname.split("/").pop();
    await env.DB.prepare("DELETE FROM sfpc_form_responses WHERE form_id = ?").bind(id).run();
    await env.DB.prepare("DELETE FROM sfpc_forms WHERE id = ?").bind(id).run();
    return Response.json({ ok: true });
  }

  // CRM & Recruitment
  if (pathname === "/api/admin/crm" && request.method === "GET") {
    const [rows, settings] = await Promise.all([
      env.DB.prepare("SELECT * FROM crm_submissions ORDER BY id DESC LIMIT 200").all(),
      getSettingsMap(env, ["recruitment_config"])
    ]);
    return Response.json({
      items: rows.results || [],
      recruitment: safeJson(settings.recruitment_config, { isOpen: true, headline: "Đợt tuyển Thành viên & Cộng tác viên SFPC 2026", deadline: "30/12/2026", openTracks: [] })
    });
  }
  if (pathname === "/api/admin/crm" && request.method === "PATCH") {
    const b = await request.json().catch(() => ({}));
    if (b.id && b.status) {
      await env.DB.prepare("UPDATE crm_submissions SET status = ? WHERE id = ?").bind(b.status, b.id).run();
      if (b.notifyEmail && b.email) {
        await sendBrandedEmail(env, {
          to: b.email,
          subject: `[SFPC] Cập nhật trạng thái hồ sơ ${b.ref_code || ""}`,
          heading: "Thông báo tiến độ hồ sơ từ SFPC",
          bodyHtml: `<p>Chào <strong>${escHtml(b.name || "bạn")}</strong>,</p><p>Hồ sơ của bạn tại SFPC vừa được cập nhật trạng thái: <strong>${escHtml(b.status)}</strong>.</p>`
        });
      }
    }
    return Response.json({ ok: true });
  }
  if (pathname === "/api/admin/recruitment" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    await setSetting(env, "recruitment_config", b);
    await writeAudit(env, admin.name, "Cập nhật Đợt tuyển nhân sự", b.isOpen ? "Mở tuyển" : "Đóng tuyển");
    return Response.json({ ok: true });
  }

  // Anonymous Inbox
  if (pathname === "/api/admin/inbox" && request.method === "GET") {
    return listAdminInboxThreads(env);
  }

  // Newsletter & HTML Emails
  if (pathname === "/api/admin/newsletter" && request.method === "GET") {
    const [subs, logs] = await Promise.all([
      env.DB.prepare("SELECT * FROM sfpc_newsletter ORDER BY id DESC LIMIT 500").all(),
      env.DB.prepare("SELECT * FROM email_logs ORDER BY id DESC LIMIT 100").all()
    ]);
    return Response.json({ subscribers: subs.results || [], logs: logs.results || [] });
  }
  if (pathname.startsWith("/api/admin/newsletter/") && request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM sfpc_newsletter WHERE id = ?").bind(pathname.split("/").pop()).run();
    return Response.json({ ok: true });
  }
  if (pathname === "/api/admin/email/send" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    if (!b.to || !b.subject || !b.body) return Response.json({ error: "Thiếu người nhận, tiêu đề hoặc nội dung." }, { status: 400 });
    const bodyHtml = String(b.body).split(/\n+/).map(p => `<p>${escHtml(p)}</p>`).join("");
    const res = await sendBrandedEmail(env, { to: b.to.trim(), subject: b.subject.trim(), heading: b.subject.trim(), bodyHtml, note: b.note || "" });
    await writeAudit(env, admin.name, "Gửi Email HTML", `${b.to} (${res.status})`);
    return Response.json({ ok: true, ...res });
  }
  if (pathname === "/api/admin/email/broadcast" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    if (!b.subject || !b.body) return Response.json({ error: "Thiếu tiêu đề hoặc nội dung bản tin." }, { status: 400 });
    const subs = await env.DB.prepare("SELECT email, name FROM sfpc_newsletter WHERE status = 'active' LIMIT 200").all();
    const list = subs.results || [];
    if (!list.length) return Response.json({ error: "Chưa có người đăng ký nhận bản tin." }, { status: 400 });
    const bodyHtml = String(b.body).split(/\n+/).map(p => `<p>${escHtml(p)}</p>`).join("");
    let sent = 0;
    for (const s of list) {
      const r = await sendBrandedEmail(env, {
        to: s.email,
        subject: b.subject.trim(),
        heading: b.subject.trim(),
        bodyHtml: `<p>Chào <strong>${escHtml(s.name || "bạn")}</strong>,</p>${bodyHtml}`,
        note: "Bạn nhận được bản tin này vì đã đăng ký tại cổng sfpc.skyfirst.io.vn."
      });
      if (r.status === "sent" || r.status === "queued_no_provider") sent += 1;
    }
    await writeAudit(env, admin.name, "Gửi Bản tin HTML hàng loạt", `${sent}/${list.length} người nhận`);
    return Response.json({ ok: true, total: list.length, sent });
  }

  // Maintenance
  if (pathname === "/api/admin/maintenance" && request.method === "GET") {
    const map = await getSettingsMap(env, ["maintenance", "maintenance_msg", "maintenance_eta"]);
    return Response.json({
      maintenance: map.maintenance === "true",
      message: map.maintenance_msg || "Cổng thông tin SFPC đang bảo trì nâng cấp định kỳ nhằm cải thiện tốc độ và bảo mật dữ liệu.",
      eta: map.maintenance_eta || ""
    });
  }
  if (pathname === "/api/admin/maintenance" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const enabled = Boolean(body.enabled);
    const message = String(body.message || "").trim() || "Cổng thông tin SFPC đang bảo trì nâng cấp định kỳ nhằm cải thiện tốc độ và bảo mật dữ liệu.";
    const eta = String(body.eta || "").trim();
    await setSetting(env, "maintenance", enabled ? "true" : "false");
    await setSetting(env, "maintenance_msg", message);
    await setSetting(env, "maintenance_eta", eta);
    await writeAudit(env, admin.name, "Chế độ Bảo trì", enabled ? "Bật bảo trì đóng website" : "Mở lại website công khai");
    return Response.json({ ok: true, maintenance: enabled, message, eta });
  }

  // Legal Config
  if (pathname === "/api/admin/legal" && request.method === "GET") {
    const map = await getSettingsMap(env, ["legal_config"]);
    return Response.json({ legal: safeJson(map.legal_config, null) });
  }
  if (pathname === "/api/admin/legal" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    await setSetting(env, "legal_config", b);
    await writeAudit(env, admin.name, "Cập nhật ĐKSD & CSBM", `ĐKSD ${b.termsVersion || ""} / CSBM ${b.privacyVersion || ""}`);
    return Response.json({ ok: true });
  }

  // R2 Media Library & Live GB Storage Meter
  if (pathname === "/api/admin/storage" && request.method === "GET") {
    let r2Objects = [];
    let r2Bytes = 0;
    if (env.STORAGE) {
      try {
        let cursor = undefined;
        do {
          const listed = await env.STORAGE.list({ cursor, limit: 500 });
          for (const obj of (listed.objects || [])) {
            r2Bytes += obj.size || 0;
            r2Objects.push({
              key: obj.key,
              size: obj.size || 0,
              uploaded: obj.uploaded ? new Date(obj.uploaded).toISOString() : "",
              url: `/api/media/${obj.key}`
            });
          }
          cursor = listed.truncated ? listed.cursor : undefined;
        } while (cursor && r2Objects.length < 1500);
      } catch {}
    }
    let d1Bytes = 0;
    try {
      const pc = await env.DB.prepare("PRAGMA page_count").first();
      const ps = await env.DB.prepare("PRAGMA page_size").first();
      d1Bytes = (pc?.page_count || 0) * (ps?.page_size || 4096);
    } catch {}
    return Response.json({
      r2: { bytes: r2Bytes, limitBytes: 10 * 1024 * 1024 * 1024, count: r2Objects.length, objects: r2Objects.sort((a, b) => (b.uploaded || "").localeCompare(a.uploaded || "")) },
      d1: { bytes: d1Bytes, limitBytes: 5 * 1024 * 1024 * 1024 }
    });
  }
  if (pathname === "/api/admin/media" && request.method === "DELETE") {
    if (!env.STORAGE) return Response.json({ error: "Chưa gắn R2 bucket." }, { status: 500 });
    const key = new URL(request.url).searchParams.get("key");
    if (!key) return Response.json({ error: "Thiếu key ảnh cần xóa." }, { status: 400 });
    await env.STORAGE.delete(key);
    await writeAudit(env, admin.name, "Xóa tệp R2", key);
    return Response.json({ ok: true });
  }
  if (pathname === "/api/admin/upload" && request.method === "POST") {
    if (!env.STORAGE) return Response.json({ error: "Chưa gắn R2 bucket." }, { status: 500 });
    const fd = await request.formData();
    const file = fd.get("file");
    const folder = String(fd.get("folder") || "media").replace(/[^a-z0-9_-]/gi, "") || "media";
    if (!file || typeof file === "string") return Response.json({ error: "Thiếu tệp ảnh." }, { status: 400 });
    const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
    const key = `${folder}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
    await env.STORAGE.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type || "image/png" } });
    await writeAudit(env, admin.name, "Tải ảnh lên R2", key);
    return Response.json({ ok: true, key, url: `/api/media/${key}` });
  }

  // Team (Org Members)
  if (pathname === "/api/admin/team" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT * FROM org_members ORDER BY id DESC").all();
    return Response.json({ members: rows.results || [] });
  }
  if (pathname === "/api/admin/team" && request.method === "POST") {
    const m = await request.json().catch(() => ({}));
    if (!m.name || !m.role) return Response.json({ error: "Thiếu họ tên hoặc chức vụ." }, { status: 400 });
    const res = await env.DB.prepare(
      "INSERT INTO org_members (name, unit, role, pill_color, photo_url, email) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(m.name.trim(), m.unit || "Ban Chủ nhiệm Câu lạc bộ", m.role.trim(), m.pill_color || "pill-blue", m.photo_url || "", m.email || "").run();
    await writeAudit(env, admin.name, "Thêm nhân sự", `${m.name.trim()} – ${m.role.trim()}`);
    return Response.json({ ok: true, id: res.meta?.last_row_id });
  }
  if (pathname.startsWith("/api/admin/team/") && request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM org_members WHERE id = ?").bind(pathname.split("/").pop()).run();
    return Response.json({ ok: true });
  }

  // Admin Users & Password/PIN
  if (pathname === "/api/admin/users" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT id, name, email, role, department, created_at FROM admin_users ORDER BY id ASC").all();
    return Response.json({ users: rows.results || [] });
  }
  if (pathname === "/api/admin/users" && request.method === "POST") {
    if (admin.role !== "chair") return Response.json({ error: "Chỉ Chủ nhiệm mới có quyền tạo tài khoản quản trị mới." }, { status: 403 });
    const u = await request.json().catch(() => ({}));
    if (!u.name || !u.email || !u.email.includes("@") || !u.password || u.password.length < 8) {
      return Response.json({ error: "Họ tên, email hợp lệ và mật khẩu >= 8 ký tự là bắt buộc." }, { status: 400 });
    }
    const salt = randomHex(16);
    const passHash = await pbkdf2Hash(u.password, salt);
    const pinHash = await pbkdf2Hash(String(u.pin || "000000"), salt);
    await env.DB.prepare(
      "INSERT INTO admin_users (name, email, role, department, salt, password_hash, pin_hash) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(u.name.trim(), u.email.trim().toLowerCase(), u.role || "lead", u.department || "Ban Chuyên môn", salt, passHash, pinHash).run();
    await writeAudit(env, admin.name, "Cấp tài khoản quản trị", `${u.email} (${u.role || "lead"})`);
    return Response.json({ ok: true });
  }
  if (pathname.startsWith("/api/admin/users/") && request.method === "DELETE") {
    if (admin.role !== "chair") return Response.json({ error: "Chỉ Chủ nhiệm mới có quyền xóa tài khoản." }, { status: 403 });
    const id = Number(pathname.split("/").pop());
    if (id === admin.id) return Response.json({ error: "Không thể tự xóa tài khoản đang đăng nhập." }, { status: 400 });
    await env.DB.prepare("DELETE FROM admin_users WHERE id = ?").bind(id).run();
    return Response.json({ ok: true });
  }
  if (pathname === "/api/admin/change-password" && request.method === "POST") {
    const b = await request.json().catch(() => ({}));
    if (!b.newPassword || b.newPassword.length < 8 || (b.newPin && !/^\d{6}$/.test(String(b.newPin)))) {
      return Response.json({ error: "Mật khẩu mới >= 8 ký tự và PIN (nếu đổi) phải đúng 6 số." }, { status: 400 });
    }
    const user = await env.DB.prepare("SELECT * FROM admin_users WHERE id = ?").bind(admin.id).first();
    if (!user) return Response.json({ error: "Không tìm thấy tài khoản." }, { status: 404 });
    const newPassHash = await pbkdf2Hash(b.newPassword, user.salt);
    const newPinHash = b.newPin ? await pbkdf2Hash(String(b.newPin), user.salt) : user.pin_hash;
    await env.DB.prepare("UPDATE admin_users SET password_hash = ?, pin_hash = ? WHERE id = ?").bind(newPassHash, newPinHash, user.id).run();
    await writeAudit(env, admin.name, "Đổi mật khẩu / PIN", user.email);
    return Response.json({ ok: true });
  }

  // Audit & Backup
  if (pathname === "/api/admin/audit" && request.method === "GET") {
    const rows = await env.DB.prepare("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100").all().catch(() => ({ results: [] }));
    return Response.json({ logs: rows.results || [] });
  }
  if (pathname === "/api/admin/backup" && request.method === "GET") {
    const [posts, forms, crm, tasks, rules, settings, news, team] = await Promise.all([
      env.DB.prepare("SELECT * FROM sfpc_posts").all(),
      env.DB.prepare("SELECT * FROM sfpc_forms").all(),
      env.DB.prepare("SELECT * FROM crm_submissions").all(),
      env.DB.prepare("SELECT * FROM tasks_8_depts").all(),
      env.DB.prepare("SELECT * FROM owl_rules").all(),
      env.DB.prepare("SELECT * FROM sfpc_site_settings").all(),
      env.DB.prepare("SELECT * FROM sfpc_newsletter").all(),
      env.DB.prepare("SELECT * FROM org_members").all()
    ]);
    await writeAudit(env, admin.name, "Sao lưu hệ thống", "Xuất gói JSON");
    return Response.json({
      exported_at: new Date().toISOString(),
      posts: posts.results, forms: forms.results, crm: crm.results, tasks: tasks.results,
      owl_rules: rules.results, settings: settings.results, newsletter: news.results, team: team.results
    });
  }

  return Response.json({ error: "Không tìm thấy endpoint quản trị." }, { status: 404 });
}
