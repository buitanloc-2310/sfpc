function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderStatusShell({ code, badge, title, description, accent = "#0b4aa2", accentSoft = "#eef4fb", iconSvg, primaryCta, secondaryCta, quickLinks = [], extraHtml = "" }) {
  const linksHtml = quickLinks.length
    ? `<div class="quick-links">${quickLinks.map(l => `<a href="${l.href}" class="q-chip">${l.label}</a>`).join("")}</div>`
    : "";
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="robots" content="noindex, nofollow">
  <title>${code} — ${escHtml(title)} | SFPC – Hệ sinh thái Sky First</title>
  <link rel="icon" type="image/png" href="/assets/favicon.png">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Be+Vietnam+Pro:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg: #f6f4ee;
      --surface: #ffffff;
      --surface-soft: #f2f6fb;
      --text: #10203a;
      --text-sec: #3e5270;
      --text-muted: #647896;
      --border: #dce4ef;
      --accent: ${accent};
      --accent-soft: ${accentSoft};
      --emerald: #0f766e;
      --emerald-soft: #e6f6f3;
      --shadow: 0 18px 48px rgba(16, 32, 58, 0.08);
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0b1220;
        --surface: #111b2e;
        --surface-soft: #16233b;
        --text: #edf3fc;
        --text-sec: #c3d2e8;
        --text-muted: #8ea3c2;
        --border: #243656;
        --accent-soft: #162844;
        --emerald: #2dd4bf;
        --emerald-soft: #102c2e;
        --shadow: 0 22px 54px rgba(0, 0, 0, 0.45);
      }
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, sans-serif;
      background: radial-gradient(circle at top right, var(--emerald-soft), transparent 44%),
                  radial-gradient(circle at bottom left, var(--accent-soft), transparent 44%),
                  var(--bg);
      color: var(--text);
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 28px 16px;
      line-height: 1.65;
    }
    .card {
      width: min(640px, 100%);
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 20px;
      box-shadow: var(--shadow);
      overflow: hidden;
    }
    .top-bar {
      height: 5px;
      background: linear-gradient(90deg, var(--accent), var(--emerald));
    }
    .inner {
      padding: 36px 34px 30px;
      text-align: center;
    }
    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 22px;
      text-decoration: none;
      color: var(--text);
    }
    .brand img {
      height: 44px;
      width: auto;
      display: block;
    }
    .brand-text {
      text-align: left;
    }
    .brand-text strong {
      display: block;
      font-family: 'Times New Roman', Times, Georgia, serif;
      font-size: 1.05rem;
      letter-spacing: 0.02em;
      color: var(--text);
    }
    .brand-text span {
      display: block;
      font-size: 0.72rem;
      color: var(--text-muted);
    }
    .code-wrap {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 14px;
      margin-bottom: 12px;
    }
    .icon-ring {
      width: 54px;
      height: 54px;
      border-radius: 14px;
      background: var(--accent-soft);
      color: var(--accent);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border: 1px solid var(--border);
    }
    .status-code {
      font-family: 'Times New Roman', Times, Georgia, serif;
      font-size: clamp(3.2rem, 9vw, 4.4rem);
      font-weight: 700;
      line-height: 1;
      letter-spacing: -0.02em;
      color: var(--accent);
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 7px;
      padding: 5px 13px;
      border-radius: 999px;
      background: var(--accent-soft);
      color: var(--accent);
      font-size: 0.76rem;
      font-weight: 600;
      letter-spacing: 0.03em;
      text-transform: uppercase;
      margin-bottom: 14px;
    }
    .pulse {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--accent);
      animation: sfpcPulse 1.8s infinite;
    }
    @keyframes sfpcPulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.35; transform: scale(0.8); }
    }
    h1 {
      font-family: 'Times New Roman', Times, Georgia, serif;
      font-size: clamp(1.55rem, 4vw, 2.05rem);
      font-weight: 700;
      color: var(--text);
      margin-bottom: 10px;
      line-height: 1.28;
    }
    .desc {
      font-size: 0.94rem;
      color: var(--text-sec);
      max-width: 500px;
      margin: 0 auto 22px;
    }
    .meta-box {
      background: var(--surface-soft);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 13px 16px;
      margin: 0 auto 22px;
      font-size: 0.85rem;
      color: var(--text-sec);
      text-align: left;
    }
    .meta-box strong { color: var(--text); }
    .actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 10px;
      margin-bottom: 18px;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      padding: 11px 20px;
      border-radius: 10px;
      font-size: 0.88rem;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      border: 1px solid transparent;
      transition: transform 0.14s ease, opacity 0.14s ease;
    }
    .btn:hover { transform: translateY(-1px); }
    .btn-primary {
      background: var(--accent);
      color: #ffffff;
    }
    .btn-outline {
      background: var(--surface);
      color: var(--text);
      border-color: var(--border);
    }
    .btn-outline:hover { border-color: var(--accent); color: var(--accent); }
    .quick-links {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 8px;
      padding-top: 8px;
    }
    .q-chip {
      font-size: 0.8rem;
      color: var(--text-sec);
      background: var(--surface-soft);
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 6px 13px;
      text-decoration: none;
      transition: border-color 0.15s ease, color 0.15s ease;
    }
    .q-chip:hover { border-color: var(--emerald); color: var(--emerald); }
    .helpline {
      border-top: 1px solid var(--border);
      background: var(--surface-soft);
      padding: 15px 24px;
      font-size: 0.78rem;
      color: var(--text-muted);
      text-align: center;
      line-height: 1.7;
    }
    .helpline strong { color: var(--text); }
    .helpline a { color: var(--emerald); text-decoration: none; font-weight: 600; }
    @media (max-width: 520px) {
      .inner { padding: 28px 20px 24px; }
    }
  </style>
</head>
<body>
  <main class="card" role="main">
    <div class="top-bar"></div>
    <div class="inner">
      <a class="brand" href="/">
        <img src="/assets/sfpc-logo.webp" alt="Logo SFPC" onerror="this.style.display='none'">
        <div class="brand-text">
          <strong>SFPC – CLB Tâm lý Xã hội Sky First</strong>
          <span>Thuộc Hệ sinh thái Sky First &bull; sfpc.skyfirst.io.vn</span>
        </div>
      </a>
      <div>
        <span class="badge"><span class="pulse"></span>${escHtml(badge)}</span>
      </div>
      <div class="code-wrap">
        <span class="icon-ring" aria-hidden="true">${iconSvg}</span>
        <div class="status-code">${code}</div>
      </div>
      <h1>${escHtml(title)}</h1>
      <p class="desc">${escHtml(description)}</p>
      ${extraHtml}
      <div class="actions">
        ${primaryCta}
        ${secondaryCta || ""}
      </div>
      ${linksHtml}
    </div>
    <footer class="helpline">
      Cần hỗ trợ khẩn cấp 24/7 tại Việt Nam: <strong>111</strong> (Bảo vệ Trẻ em) &bull;
      <strong>117</strong> (Phòng chống Bạo lực Gia đình) &bull;
      <strong>115</strong> (Cấp cứu Y tế) &bull;
      Email chính thức: <a href="mailto:sfpc@skyfirst.io.vn">sfpc@skyfirst.io.vn</a>
    </footer>
  </main>
</body>
</html>`;
}

export function render404Page(pathname = "") {
  const safePath = escHtml(pathname);
  return renderStatusShell({
    code: "404",
    badge: "Không tìm thấy đường dẫn",
    title: "Trang bạn tìm kiếm hiện không tồn tại",
    description: "Liên kết này có thể đã được di chuyển, đổi địa chỉ hoặc gõ nhầm. Bạn có thể quay về Trang chủ SFPC hoặc chọn nhanh chuyên mục học thuật bên dưới.",
    accent: "#0b4aa2",
    accentSoft: "#eef4fb",
    iconSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/><path d="M8.5 11h5"/></svg>`,
    extraHtml: safePath ? `<div class="meta-box"><strong>Đường dẫn vừa truy cập:</strong> <code>${safePath}</code></div>` : "",
    primaryCta: `<a href="/" class="btn btn-primary">Về Trang chủ SFPC</a>`,
    secondaryCta: `<a href="/#anonymous-inbox" class="btn btn-outline">Hộp thư Tâm lý Ẩn danh</a>`,
    quickLinks: [
      { href: "/#about", label: "Giới thiệu SFPC" },
      { href: "/#team", label: "Nhân sự SFPC" },
      { href: "/#research", label: "Nghiên cứu Khoa học" },
      { href: "/#library", label: "Thư viện Tri thức" },
      { href: "/#join", label: "Tham gia Câu lạc bộ" }
    ]
  });
}

export function renderMaintenancePage(message = "", eta = "") {
  const msgText = String(message || "").trim() || "Hệ thống SFPC đang bảo trì nâng cấp định kỳ nhằm tối ưu tốc độ và an toàn dữ liệu. Vui lòng quay lại sau ít phút.";
  const etaHtml = eta && String(eta).trim()
    ? `<div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--border);"><strong>Thời gian dự kiến mở lại:</strong> ${escHtml(eta)}</div>`
    : "";
  return renderStatusShell({
    code: "503",
    badge: "Đang bảo trì nâng cấp hệ thống",
    title: "Cổng thông tin SFPC tạm đóng để bảo trì",
    description: "Chúng tôi đang hoàn thiện nâng cấp hạ tầng học thuật và bảo mật. Dữ liệu Hộp thư Tâm lý Ẩn danh của bạn vẫn được mã hóa an toàn tuyệt đối.",
    accent: "#0f766e",
    accentSoft: "#e6f6f3",
    iconSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>`,
    extraHtml: `<div class="meta-box"><strong>Thông báo từ Ban Chủ nhiệm SFPC:</strong><div style="margin-top:4px;">${escHtml(msgText)}</div>${etaHtml}</div>`,
    primaryCta: `<button type="button" onclick="window.location.reload()" class="btn btn-primary">Kiểm tra lại trạng thái</button>`,
    secondaryCta: `<a href="https://skyfirst.io.vn" class="btn btn-outline" target="_blank" rel="noopener">Cổng Hệ sinh thái Sky First</a>`
  });
}

export function render403Page() {
  return renderStatusShell({
    code: "403",
    badge: "Khu vực hạn chế quyền truy cập",
    title: "Bạn chưa có quyền mở trang này",
    description: "Tài nguyên này chỉ dành cho Ban Chủ nhiệm và nhân sự nội bộ được phân quyền của Câu lạc bộ Tâm lý Xã hội Sky First.",
    accent: "#b45309",
    accentSoft: "#fef3c7",
    iconSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
    primaryCta: `<a href="/" class="btn btn-primary">Quay về Trang chủ SFPC</a>`,
    secondaryCta: `<a href="/#contact" class="btn btn-outline">Liên hệ Ban Tổ chức</a>`
  });
}

export function render500Page(errorId = "") {
  return renderStatusShell({
    code: "500",
    badge: "Gián đoạn kết nối tạm thời",
    title: "Hệ thống đang gặp sự cố kỹ thuật ngắn",
    description: "Máy chủ vừa gặp gián đoạn ngoài ý muốn khi xử lý yêu cầu của bạn. Xin hãy tải lại trang sau vài giây hoặc quay về Trang chủ.",
    accent: "#b91c1c",
    accentSoft: "#fee2e2",
    iconSvg: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`,
    extraHtml: errorId ? `<div class="meta-box"><strong>Mã tham chiếu sự cố:</strong> <code>${escHtml(errorId)}</code></div>` : "",
    primaryCta: `<button type="button" onclick="window.location.reload()" class="btn btn-primary">Tải lại trang</button>`,
    secondaryCta: `<a href="/" class="btn btn-outline">Về Trang chủ SFPC</a>`
  });
}
