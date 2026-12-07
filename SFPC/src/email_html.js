export function renderBrandedHtmlEmail({ subject, heading, bodyHtml, note }) {
  return `<!DOCTYPE html>
<html lang="vi">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:24px;background:#f4f7fb;font-family:'Be Vietnam Pro',Arial,sans-serif;color:#10203a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #d6e2f0;border-radius:14px;overflow:hidden;">
    <tr>
      <td style="background:linear-gradient(135deg,#0b4aa2,#0f766e);padding:22px 26px;color:#ffffff;">
        <div style="font-family:'Times New Roman',Georgia,serif;font-size:21px;font-weight:700;">SFPC – Câu lạc bộ Tâm lý Xã hội Sky First</div>
        <div style="font-size:12px;opacity:0.92;margin-top:4px;">Thuộc Hệ sinh thái Sky First &bull; sfpc.skyfirst.io.vn</div>
      </td>
    </tr>
    <tr>
      <td style="padding:26px;font-size:14px;line-height:1.75;color:#273a57;">
        <h2 style="font-family:'Times New Roman',Georgia,serif;font-size:20px;color:#0b4aa2;margin:0 0 14px;">${heading || subject}</h2>
        ${bodyHtml}
        ${note ? `<div style="margin-top:18px;padding:12px 14px;background:#eef4fb;border-left:3px solid #0f766e;border-radius:6px;font-size:12px;color:#394d6c;">${note}</div>` : ""}
      </td>
    </tr>
    <tr>
      <td style="background:#f8fafd;padding:16px 26px;border-top:1px solid #d6e2f0;font-size:11.5px;color:#5d7290;line-height:1.6;">
        <strong>SFPC – Sky First Psychology Club</strong> | Email: sfpc@skyfirst.io.vn | Website: sfpc.skyfirst.io.vn<br>
        Hỗ trợ khẩn cấp 24/7 — Trẻ em (&lt;18): <strong>111</strong> &bull; Người lớn (Bạo lực gia đình): <strong>117</strong> &bull; Cấp cứu Y tế: <strong>115</strong>.
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function sendBrandedEmail(env, { to, subject, heading, bodyHtml, note }) {
  const html = renderBrandedHtmlEmail({ subject, heading, bodyHtml, note });
  const fromEmail = env.CONTACT_EMAIL || "sfpc@skyfirst.io.vn";
  let status = "queued_no_provider";
  let provider = "log_only";

  if (env.RESEND_API_KEY) {
    provider = "resend";
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: `SFPC Sky First <${fromEmail}>`,
          to: [to],
          subject,
          html
        })
      });
      status = res.ok ? "sent" : `error_${res.status}`;
    } catch {
      status = "network_error";
    }
  }

  if (env.DB) {
    await env.DB.prepare(
      "INSERT INTO email_logs (recipient, subject, status, provider) VALUES (?, ?, ?, ?)"
    ).bind(to, subject, status, provider).run();
  }
  return { status, provider };
}
