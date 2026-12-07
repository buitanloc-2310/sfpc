import { pbkdf2Hash, randomHex, encryptAesGcm, decryptAesGcm, timingSafeEqual } from "./crypto.js";
import { sendBrandedEmail } from "./email_html.js";

const CRISIS_RE = /tự tử|tự hại|rạch tay|chết đi|xâm hại|hiếp dâm|cưỡng bức|bị đánh|tống tiền|đe dọa tung ảnh/i;

export async function handleInboxSend(request, env) {
  const { topic, pin, message, notifyEmail, allowPublic } = await request.json().catch(() => ({}));
  if (!/^\d{4}$/.test(String(pin || "")) || !message || message.trim().length < 10) {
    return Response.json({ error: "Vui lòng đặt PIN đúng 4 chữ số và chia sẻ ít nhất 10 ký tự." }, { status: 400 });
  }
  const code = "SFPC-AN-" + Math.floor(100000 + Math.random() * 900000);
  const pinSalt = randomHex(12);
  const pinHash = await pbkdf2Hash(String(pin), pinSalt);
  const encKey = env.INBOX_ENCRYPTION_KEY || env.SESSION_SECRET || "SFPC-INBOX-AES-KEY";
  const encMsg = await encryptAesGcm(message.trim(), encKey);
  const isEscalated = CRISIS_RE.test(message) || String(topic || "").includes("Ưu tiên") ? 1 : 0;

  let encEmail = "";
  if (notifyEmail && notifyEmail.includes("@")) {
    const e = await encryptAesGcm(notifyEmail.trim(), encKey);
    encEmail = JSON.stringify(e);
  }

  // Zero IP logging! Auto-purge after 30 days
  await env.DB.prepare(
    "INSERT INTO anon_inbox_threads (code, pin_salt, pin_hash, topic, notify_email_enc, allow_public, is_escalated, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '+30 days'))"
  ).bind(code, pinSalt, pinHash, String(topic || "Tâm lý"), encEmail, allowPublic ? 1 : 0, isEscalated).run();

  await env.DB.prepare(
    "INSERT INTO anon_inbox_messages (thread_code, sender_role, ciphertext_b64, iv_b64) VALUES (?, 'sender', ?, ?)"
  ).bind(code, encMsg.ciphertext_b64, encMsg.iv_b64).run();

  if (isEscalated && env.CONTACT_EMAIL) {
    await sendBrandedEmail(env, {
      to: env.CONTACT_EMAIL,
      subject: `[SFPC KHẨN CẤP] Hộp thư ẩn danh ${code} cần ưu tiên`,
      heading: "Cảnh báo ưu tiên từ Hộp thư Tâm lý Ẩn danh",
      bodyHtml: `<p>Hệ thống vừa tiếp nhận một chia sẻ ẩn danh có dấu hiệu rủi ro cao với mã <strong>${code}</strong> (Chủ đề: ${topic}). Vui lòng đăng nhập cổng quản trị SFPC để rà soát và phản hồi sớm nhất.</p>`,
      note: "Nội dung chi tiết được mã hóa AES-256-GCM và chỉ xem được trong cổng quản trị sau khi xác thực 2 lớp."
    });
  }

  return Response.json({ ok: true, code, escalated: Boolean(isEscalated) });
}

export async function handleInboxLookup(request, env) {
  const { code, pin } = await request.json().catch(() => ({}));
  const thread = await env.DB.prepare("SELECT * FROM anon_inbox_threads WHERE code = ?").bind(String(code || "").toUpperCase()).first();
  if (!thread) return Response.json({ error: "Mã tra cứu hoặc PIN chưa chính xác." }, { status: 404 });

  const h = await pbkdf2Hash(String(pin || ""), thread.pin_salt);
  if (!timingSafeEqual(h, thread.pin_hash)) {
    return Response.json({ error: "Mã tra cứu hoặc PIN chưa chính xác." }, { status: 401 });
  }

  const rows = await env.DB.prepare(
    "SELECT sender_role, ciphertext_b64, iv_b64, created_at FROM anon_inbox_messages WHERE thread_code = ? ORDER BY id ASC"
  ).bind(thread.code).all();
  const encKey = env.INBOX_ENCRYPTION_KEY || env.SESSION_SECRET || "SFPC-INBOX-AES-KEY";

  const messages = [];
  for (const r of (rows.results || [])) {
    const text = await decryptAesGcm(r.ciphertext_b64, r.iv_b64, encKey);
    messages.push({ role: r.sender_role, text, time: r.created_at });
  }
  return Response.json({ ok: true, code: thread.code, topic: thread.topic, escalated: Boolean(thread.is_escalated), messages });
}

export async function handleInboxReply(request, env, isAdmin = false) {
  const { code, pin, message } = await request.json().catch(() => ({}));
  const thread = await env.DB.prepare("SELECT * FROM anon_inbox_threads WHERE code = ?").bind(String(code || "").toUpperCase()).first();
  if (!thread || !message || !message.trim()) return Response.json({ error: "Thiếu dữ liệu phản hồi." }, { status: 400 });

  if (!isAdmin) {
    const h = await pbkdf2Hash(String(pin || ""), thread.pin_salt);
    if (!timingSafeEqual(h, thread.pin_hash)) return Response.json({ error: "PIN chưa chính xác." }, { status: 401 });
  }

  const encKey = env.INBOX_ENCRYPTION_KEY || env.SESSION_SECRET || "SFPC-INBOX-AES-KEY";
  const encMsg = await encryptAesGcm(message.trim(), encKey);
  await env.DB.prepare(
    "INSERT INTO anon_inbox_messages (thread_code, sender_role, ciphertext_b64, iv_b64) VALUES (?, ?, ?, ?)"
  ).bind(thread.code, isAdmin ? "sfpc" : "sender", encMsg.ciphertext_b64, encMsg.iv_b64).run();

  await env.DB.prepare("UPDATE anon_inbox_threads SET expires_at = datetime('now', '+30 days') WHERE code = ?").bind(thread.code).run();

  // If admin replied and user left an optional notify email, send neutral HTML email (NEVER leaks sensitive content!)
  if (isAdmin && thread.notify_email_enc) {
    try {
      const parsed = JSON.parse(thread.notify_email_enc);
      const toEmail = await decryptAesGcm(parsed.ciphertext_b64, parsed.iv_b64, encKey);
      await sendBrandedEmail(env, {
        to: toEmail,
        subject: "[SFPC] Hộp thư ẩn danh của bạn đã có phản hồi mới",
        heading: "Ban Bảo vệ & An toàn Cộng đồng SFPC đã phản hồi",
        bodyHtml: `<p>Hộp thư ẩn danh mã <strong>${thread.code}</strong> của bạn vừa nhận được phản hồi mới. Hãy truy cập <a href="${env.SITE_URL || "https://sfpc.skyfirst.io.vn"}#anonymous-inbox">sfpc.skyfirst.io.vn</a> và nhập Mã tra cứu cùng PIN 4 số để đọc riêng tư.</p>`,
        note: "Để bảo vệ quyền riêng tư tuyệt đối, email này không bao giờ đính kèm nội dung cuộc trò chuyện."
      });
    } catch {}
  }

  return Response.json({ ok: true });
}

export async function handleInboxDelete(request, env) {
  const { code, pin } = await request.json().catch(() => ({}));
  const thread = await env.DB.prepare("SELECT * FROM anon_inbox_threads WHERE code = ?").bind(String(code || "").toUpperCase()).first();
  if (!thread) return Response.json({ ok: true });
  const h = await pbkdf2Hash(String(pin || ""), thread.pin_salt);
  if (!timingSafeEqual(h, thread.pin_hash)) return Response.json({ error: "PIN chưa chính xác." }, { status: 401 });

  await env.DB.prepare("DELETE FROM anon_inbox_messages WHERE thread_code = ?").bind(thread.code).run();
  await env.DB.prepare("DELETE FROM anon_inbox_threads WHERE code = ?").bind(thread.code).run();
  return Response.json({ ok: true });
}

export async function listAdminInboxThreads(env) {
  if (!env.DB) return Response.json({ threads: [] });
  try {
    const encKey = env.INBOX_ENCRYPTION_KEY || env.SESSION_SECRET || "SFPC-INBOX-AES-KEY";
    const threads = await env.DB.prepare("SELECT code, topic, is_escalated, allow_public, created_at, expires_at FROM anon_inbox_threads ORDER BY is_escalated DESC, id DESC LIMIT 50").all();
    const out = [];
    for (const t of (threads.results || [])) {
      const msgsRes = await env.DB.prepare("SELECT sender_role, ciphertext_b64, iv_b64, created_at FROM anon_inbox_messages WHERE thread_code = ? ORDER BY id ASC").bind(t.code).all();
      const messages = [];
      for (const m of (msgsRes.results || [])) {
        try {
          const text = await decryptAesGcm(m.ciphertext_b64, m.iv_b64, encKey);
          messages.push({ role: m.sender_role, text, time: m.created_at });
        } catch {
          messages.push({ role: m.sender_role, text: "[Không giải mã được — kiểm tra INBOX_ENCRYPTION_KEY]", time: m.created_at });
        }
      }
      out.push({
        code: t.code,
        topic: t.topic,
        escalated: Boolean(t.is_escalated),
        allowPublic: Boolean(t.allow_public),
        createdAt: t.created_at,
        expiresAt: t.expires_at,
        messages
      });
    }
    return Response.json({ threads: out });
  } catch (err) {
    return Response.json({ threads: [], error: err?.message });
  }
}
