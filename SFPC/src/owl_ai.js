import { sha256Hex } from "./crypto.js";

const SYSTEM_PROMPT = `Bạn là Cú Tri Thức SFPC – trợ lý tri thức khoa học của Câu lạc bộ Tâm lý Xã hội Sky First (sfpc.skyfirst.io.vn), trực thuộc Hệ sinh thái Sky First.
Nguyên tắc bắt buộc:
1. Trả lời bằng tiếng Việt chuẩn mực, ngắn gọn, chính xác khoa học (khoảng 60–110 từ), chia rõ: Giải thích cốt lõi, Ví dụ thực tế và Gợi ý áp dụng.
2. Nắm chuẩn bối cảnh Việt Nam: Tổng đài Bảo vệ Trẻ em là 111 (<18 tuổi); Tổng đài Phòng chống Bạo lực Gia đình người lớn là 117; Ngôi nhà Bình yên 1900 969 680; Cấp cứu y tế/trầm cảm là 115 (1900 1267 tại TP.HCM); Đường dây nóng Ngày mai 096 306 1414; CSAGA 1900 599 930.
3. Chỉ gọi là "Hệ sinh thái Sky First" (các cổng: skyfirst.io.vn, sfec.skyfirst.io.vn, xanh.skyfirst.io.vn, nghiepvu.skyfirst.io.vn và sfpc.skyfirst.io.vn).
4. Tuyệt đối không chẩn đoán bệnh lý y khoa hay kê đơn thuốc.
5. Trả về JSON hợp lệ với đúng các trường: {"title":"...","explain":"...","example":"...","tip":"...","mood":"curious|thinking|surprised|encourage|happy"}.`;

function parseAiOutput(rawText, fallbackTitle) {
  if (!rawText || typeof rawText !== "string") return null;
  const cleaned = rawText.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const obj = JSON.parse(match[0]);
      if (obj && (obj.explain || obj.explanation)) {
        return {
          title: obj.title || fallbackTitle,
          explain: obj.explain || obj.explanation,
          example: obj.example || "",
          tip: obj.tip || "",
          mood: obj.mood || "curious"
        };
      }
    } catch {}
  }
  // Graceful plain-text fallback so valid Vietnamese answers are never discarded!
  if (cleaned.length >= 20) {
    return {
      title: fallbackTitle,
      explain: cleaned.slice(0, 520),
      example: "",
      tip: "",
      mood: "curious"
    };
  }
  return null;
}

async function ensureOwlTables(env) {
  if (!env.DB) return false;
  try {
    await env.DB.batch([
      env.DB.prepare("CREATE TABLE IF NOT EXISTS owl_rules (id INTEGER PRIMARY KEY AUTOINCREMENT, keyword TEXT NOT NULL UNIQUE, title TEXT NOT NULL, explanation TEXT NOT NULL, tip TEXT DEFAULT '', updated_at TEXT NOT NULL DEFAULT (datetime('now')))"),
      env.DB.prepare("CREATE TABLE IF NOT EXISTS owl_cache (query_hash TEXT PRIMARY KEY, query_text TEXT NOT NULL, response_json TEXT NOT NULL, provider TEXT NOT NULL, hit_count INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL)")
    ]);
    return true;
  } catch {
    return false;
  }
}

async function callGemini(env, query, context) {
  const apiKey = (env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return { result: null, error: "missing_gemini_key" };

  const primaryModel = (env.GEMINI_MODEL || "gemini-2.5-flash").trim();
  const models = primaryModel === "gemini-2.0-flash"
    ? ["gemini-2.0-flash", "gemini-2.5-flash"]
    : [primaryModel, "gemini-2.0-flash"];

  let lastErr = "gemini_failed";
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const genCfg = {
        temperature: 0.25,
        maxOutputTokens: 1024,
        responseMimeType: "application/json"
      };
      // Disable hidden thinking tokens on 2.5-flash for ultra-fast <1s responses without truncating JSON
      if (model.includes("2.5")) {
        genCfg.thinkingConfig = { thinkingBudget: 0 };
      }
      const res = await fetch(url, {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{
            role: "user",
            parts: [{ text: `Cụm từ cần giải thích: "${query}"\nNgữ cảnh trang: "${context || "Cổng thông tin SFPC"}"` }]
          }],
          generationConfig: genCfg
        })
      });
      if (!res.ok) {
        lastErr = `gemini_${model}_http_${res.status}`;
        continue;
      }
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const text = parts.map(p => p.text || "").join("\n").trim();
      const parsed = parseAiOutput(text, query);
      if (parsed) return { result: { parsed, provider: `gemini:${model}` }, error: null };
      lastErr = `gemini_${model}_empty_parse`;
    } catch (err) {
      lastErr = `gemini_${model}_${err?.name || "error"}`;
    } finally {
      clearTimeout(timer);
    }
  }
  return { result: null, error: lastErr };
}

async function callWorkersAI(env, query, context) {
  if (!env.AI) return { result: null, error: "missing_workers_ai_binding" };
  const primary = (env.WORKERS_AI_MODEL || "@cf/meta/llama-3.1-8b-instruct").trim();
  const models = [primary, "@cf/meta/llama-3.1-8b-instruct-fast"].filter((v, i, a) => a.indexOf(v) === i);

  let lastErr = "workers_ai_failed";
  for (const model of models) {
    try {
      const res = await env.AI.run(model, {
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: `Giải thích ngắn gọn bằng tiếng Việt cụm từ: "${query}" (Ngữ cảnh: "${context || "SFPC"}"). Trả về đúng JSON {"title","explain","example","tip","mood"}.` }
        ],
        max_tokens: 480,
        temperature: 0.25
      });
      let raw = "";
      if (typeof res === "string") raw = res;
      else if (res && typeof res.response === "string") raw = res.response;
      else if (res && res.response && typeof res.response === "object") raw = JSON.stringify(res.response);
      else if (res && typeof res.result === "string") raw = res.result;

      const parsed = parseAiOutput(raw, query);
      if (parsed) return { result: { parsed, provider: `workers_ai:${model}` }, error: null };
      lastErr = `workers_ai_${model}_empty`;
    } catch (err) {
      lastErr = `workers_ai_${model}_${err?.message || "error"}`;
    }
  }
  return { result: null, error: lastErr };
}

export async function handleAiHealth(env) {
  const dbReady = await ensureOwlTables(env);
  return Response.json({
    ok: true,
    gemini_configured: Boolean((env.GEMINI_API_KEY || "").trim()),
    gemini_model: env.GEMINI_MODEL || "gemini-2.5-flash",
    workers_ai_bound: Boolean(env.AI),
    workers_ai_model: env.WORKERS_AI_MODEL || "@cf/meta/llama-3.1-8b-instruct",
    ai_priority: env.AI_PRIORITY || "gemini_first",
    db_ready: dbReady
  });
}

export async function handleOwlExplain(request, env) {
  if (env.DB) {
    try {
      const cfgRow = await env.DB.prepare("SELECT value FROM sfpc_site_settings WHERE key = 'owl_config'").first();
      if (cfgRow?.value) {
        const cfg = JSON.parse(cfgRow.value);
        if (cfg.enabled === false) {
          return Response.json({ title: "Cú Tri Thức đang tạm tắt", explain: "Quản trị viên SFPC đang tạm tắt tra cứu AI tự động.", example: "", tip: "", mood: "thinking", provider: "disabled" });
        }
      }
    } catch {}
  }
  const body = await request.json().catch(() => ({}));
  const query = String(body.query || "").replace(/\s+/g, " ").trim();
  const context = String(body.context || "").slice(0, 200);

  if (!query || query.length < 2) {
    return Response.json({ error: "Vui lòng nhập hoặc bôi đen từ khóa cần giải thích." }, { status: 400 });
  }
  const words = query.split(/\s+/).filter(Boolean);
  if (words.length > 30) {
    return Response.json({
      too_long: true,
      title: "Đoạn bạn chọn quá dài",
      explain: `Bạn vừa chọn ${words.length} từ, vượt giới hạn tối đa 30 từ. Vui lòng chọn ngắn gọn hơn để Cú Tri Thức giải thích chính xác.`,
      mood: "surprised"
    });
  }

  const dbOk = await ensureOwlTables(env);

  // Layer 1 & 2: SFPC Priority Rules & D1 Edge Cache (< 50ms) — wrapped safely so DB issues never block AI!
  if (dbOk) {
    try {
      const rule = await env.DB.prepare(
        "SELECT title, explanation, tip FROM owl_rules WHERE lower(keyword) = lower(?) LIMIT 1"
      ).bind(query).first();
      if (rule) {
        return Response.json({
          title: rule.title,
          explain: rule.explanation,
          tip: rule.tip,
          mood: "curious",
          provider: "sfpc_priority"
        });
      }
      const qHash = await sha256Hex(query.toLowerCase());
      const cached = await env.DB.prepare(
        "SELECT response_json, provider FROM owl_cache WHERE query_hash = ? AND expires_at > datetime('now') LIMIT 1"
      ).bind(qHash).first();
      if (cached) {
        await env.DB.prepare("UPDATE owl_cache SET hit_count = hit_count + 1 WHERE query_hash = ?").bind(qHash).run().catch(() => {});
        return Response.json({ ...JSON.parse(cached.response_json), provider: `${cached.provider}_cache` });
      }
    } catch {}
  }

  // Layer 3: Hybrid Dual-AI (Gemini <-> Workers AI automatic failover)
  const priority = env.AI_PRIORITY || "gemini_first";
  let chosen = null;
  let diag = [];

  if (priority === "workers_first") {
    const w = await callWorkersAI(env, query, context);
    if (w.result) chosen = w.result;
    else {
      diag.push(w.error);
      const g = await callGemini(env, query, context);
      if (g.result) chosen = g.result;
      else diag.push(g.error);
    }
  } else {
    const g = await callGemini(env, query, context);
    if (g.result) chosen = g.result;
    else {
      diag.push(g.error);
      const w = await callWorkersAI(env, query, context);
      if (w.result) chosen = w.result;
      else diag.push(w.error);
    }
  }

  if (!chosen || !chosen.parsed) {
    return Response.json({
      title: "Chưa kết nối được bộ máy AI",
      explain: "Cả hai bộ máy Gemini và Workers AI đều chưa phản hồi. Vui lòng kiểm tra trạng thái tại /api/ai-health hoặc thử lại sau giây lát.",
      mood: "thinking",
      provider: "fallback",
      diagnostics: diag
    });
  }

  const payload = {
    title: chosen.parsed.title || query,
    explain: chosen.parsed.explain || "",
    example: chosen.parsed.example || "",
    tip: chosen.parsed.tip || "",
    mood: chosen.parsed.mood || "curious",
    provider: chosen.provider
  };

  if (dbOk) {
    try {
      const qHash = await sha256Hex(query.toLowerCase());
      await env.DB.prepare(
        "INSERT OR REPLACE INTO owl_cache (query_hash, query_text, response_json, provider, expires_at) VALUES (?, ?, ?, ?, datetime('now', '+7 days'))"
      ).bind(qHash, query, JSON.stringify(payload), chosen.provider).run();
    } catch {}
  }

  return Response.json(payload);
}
