import { pbkdf2Hash, randomHex, signSessionToken, verifySessionToken, getCookie, timingSafeEqual } from "./crypto.js";

const COOKIE_NAME = "sfpc_admin_session";

export async function requireAdmin(request, env) {
  const token = getCookie(request, COOKIE_NAME);
  if (!token) return null;
  const secret = env.SESSION_SECRET || "SFPC-CHANGE-SESSION-SECRET";
  return verifySessionToken(token, secret);
}

export async function handleAuthStatus(request, env) {
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS admin_users (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, role TEXT NOT NULL DEFAULT 'chair', department TEXT NOT NULL DEFAULT 'Ban Chủ nhiệm Câu lạc bộ', salt TEXT NOT NULL, password_hash TEXT NOT NULL, pin_hash TEXT NOT NULL, recovery_hashes TEXT NOT NULL DEFAULT '[]', failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')))").run();
  try { await env.DB.prepare("CREATE TABLE IF NOT EXISTS audit_logs (id INTEGER PRIMARY KEY AUTOINCREMENT, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')))").run(); } catch {}
  const row = await env.DB.prepare("SELECT COUNT(*) as c FROM admin_users").first();
  const session = await requireAdmin(request, env);
  return Response.json({ initialized: (row?.c || 0) > 0, authenticated: Boolean(session), user: session ? { name: session.name, email: session.email, role: session.role, dept: session.dept } : null });
}

export async function handleFirstRunSetup(request, env) {
  const existing = await env.DB.prepare("SELECT COUNT(*) as c FROM admin_users").first();
  if ((existing?.c || 0) > 0) {
    return Response.json({ error: "Hệ thống đã được khởi tạo quản trị viên." }, { status: 403 });
  }
  const { name, email, password, pin } = await request.json().catch(() => ({}));
  if (!name || !email || !email.includes("@") || !password || password.length < 8 || !/^\d{6}$/.test(String(pin || ""))) {
    return Response.json({ error: "Thông tin chưa hợp lệ (mật khẩu >= 8 ký tự, PIN đúng 6 số)." }, { status: 400 });
  }
  const salt = randomHex(16);
  const password_hash = await pbkdf2Hash(password, salt);
  const pin_hash = await pbkdf2Hash(String(pin), salt);
  const codes = Array.from({ length: 5 }, () => "SFPC-REC-" + Math.floor(1000 + Math.random() * 9000));
  const recHashes = await Promise.all(codes.map(c => pbkdf2Hash(c, salt)));

  await env.DB.prepare(
    "INSERT INTO admin_users (name, email, role, salt, password_hash, pin_hash, recovery_hashes) VALUES (?, ?, 'chair', ?, ?, ?, ?)"
  ).bind(name.trim(), email.trim().toLowerCase(), salt, password_hash, pin_hash, JSON.stringify(recHashes)).run();

  try { await env.DB.prepare("INSERT INTO audit_logs (actor, action, detail) VALUES (?, ?, ?)")
    .bind(name.trim(), "Khởi tạo hệ thống", `Tạo Chủ nhiệm tối cao ${email.trim().toLowerCase()}`).run(); } catch {}

  return Response.json({ ok: true, recovery_codes: codes });
}

export async function handleVerifyPin(request, env) {
  const { pin } = await request.json().catch(() => ({}));
  const admin = await env.DB.prepare("SELECT id, salt, pin_hash, failed_attempts, locked_until FROM admin_users WHERE role = 'chair' LIMIT 1").first();
  if (!admin) return Response.json({ error: "Chưa khởi tạo quản trị viên." }, { status: 404 });

  if (admin.locked_until && Date.now() < admin.locked_until) {
    return Response.json({ error: "Cổng PIN tạm khóa do nhập sai nhiều lần. Thử lại sau 15 phút hoặc dùng Mã khôi phục." }, { status: 429 });
  }
  const h = await pbkdf2Hash(String(pin || ""), admin.salt);
  if (!timingSafeEqual(h, admin.pin_hash)) {
    const nextFail = (admin.failed_attempts || 0) + 1;
    const lockUntil = nextFail >= 5 ? Date.now() + 15 * 60 * 1000 : 0;
    await env.DB.prepare("UPDATE admin_users SET failed_attempts = ?, locked_until = ? WHERE id = ?")
      .bind(nextFail, lockUntil, admin.id).run();
    return Response.json({ error: `Mã PIN không chính xác (${nextFail}/5).` }, { status: 401 });
  }
  await env.DB.prepare("UPDATE admin_users SET failed_attempts = 0, locked_until = 0 WHERE id = ?").bind(admin.id).run();
  return Response.json({ ok: true });
}

export async function handleLogin(request, env) {
  try {
    const { email, password } = await request.json().catch(() => ({}));
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail || !password) {
      return Response.json({ error: "Vui lòng nhập đầy đủ email và mật khẩu." }, { status: 400 });
    }
    const user = await env.DB.prepare("SELECT * FROM admin_users WHERE lower(trim(email)) = ? LIMIT 1")
      .bind(cleanEmail).first();
    if (!user) return Response.json({ error: "Email hoặc mật khẩu chưa đúng." }, { status: 401 });

    const h = await pbkdf2Hash(String(password), user.salt);
    if (!timingSafeEqual(h, user.password_hash)) {
      return Response.json({ error: "Email hoặc mật khẩu chưa đúng." }, { status: 401 });
    }

    const secret = env.SESSION_SECRET || "SFPC-CHANGE-SESSION-SECRET";
    const token = await signSessionToken(
      { id: user.id, name: user.name, email: user.email, role: user.role, dept: user.department, exp: Date.now() + 12 * 3600 * 1000 },
      secret
    );
    try {
      await env.DB.prepare("INSERT INTO audit_logs (actor, action, detail) VALUES (?, ?, ?)")
        .bind(user.name, "Đăng nhập thành công", user.email).run();
    } catch {}

    const isHttps = request.url.startsWith("https://");
    const cookieStr = `${COOKIE_NAME}=${token}; HttpOnly;${isHttps ? " Secure;" : ""} SameSite=Lax; Path=/; Max-Age=43200`;
    return new Response(JSON.stringify({ ok: true, user: { name: user.name, email: user.email, role: user.role, dept: user.department } }), {
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Set-Cookie": cookieStr
      }
    });
  } catch (err) {
    return Response.json({ error: "Lỗi máy chủ khi đăng nhập: " + (err?.message || "DB error") }, { status: 500 });
  }
}

export async function handleRecover(request, env) {
  const { code, newPassword, newPin } = await request.json().catch(() => ({}));
  if (!code || !newPassword || newPassword.length < 8 || !/^\d{6}$/.test(String(newPin || ""))) {
    return Response.json({ error: "Mật khẩu mới >= 8 ký tự và PIN phải đúng 6 chữ số." }, { status: 400 });
  }
  const admin = await env.DB.prepare("SELECT * FROM admin_users WHERE role = 'chair' LIMIT 1").first();
  if (!admin) return Response.json({ error: "Không tìm thấy tài khoản Chủ nhiệm." }, { status: 404 });
  const hashes = JSON.parse(admin.recovery_hashes || "[]");
  const ch = await pbkdf2Hash(String(code).trim().toUpperCase(), admin.salt);
  const idx = hashes.indexOf(ch);
  if (idx === -1) return Response.json({ error: "Mã khôi phục không hợp lệ hoặc đã sử dụng." }, { status: 401 });

  hashes.splice(idx, 1);
  const newPassHash = await pbkdf2Hash(newPassword, admin.salt);
  const newPinHash = await pbkdf2Hash(String(newPin), admin.salt);
  await env.DB.prepare(
    "UPDATE admin_users SET password_hash = ?, pin_hash = ?, recovery_hashes = ?, failed_attempts = 0, locked_until = 0 WHERE id = ?"
  ).bind(newPassHash, newPinHash, JSON.stringify(hashes), admin.id).run();
  try { await env.DB.prepare("INSERT INTO audit_logs (actor, action, detail) VALUES (?, ?, ?)")
    .bind(admin.name, "Khôi phục quyền Chủ nhiệm", "Đặt lại mật khẩu và PIN 6 số bằng mã dự phòng").run(); } catch {}
  return Response.json({ ok: true });
}

export async function handleLogout() {
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
    }
  });
}
