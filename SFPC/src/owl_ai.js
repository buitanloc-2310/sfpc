import { sha256Hex } from "./crypto.js";

const SYSTEM_PROMPT = `Bạn là Cú Tri Thức SFPC – trợ lý tri thức khoa học của Câu lạc bộ Tâm lý Xã hội Sky First (sfpc.skyfirst.io.vn), trực thuộc Hệ sinh thái Sky First.
Nguyên tắc bắt buộc:
1. Trả lời bằng tiếng Việt chuẩn mực, ngắn gọn, chính xác khoa học (tối đa 120 từ), chia rõ: Giải thích cốt lõi, Ví dụ thực tế (nếu là khái niệm tâm lý) và Gợi ý áp dụng.
2. Nắm chuẩn bối cảnh Việt Nam: Tổng đài Bảo vệ Trẻ em là 111 (<18 tuổi); Tổng đài Phòng chống Bạo lực Gia đình người lớn là 117; Cấp cứu y tế/trầm cảm là 115 (1900 1267 tại TP.HCM); Đường dây nóng Ngày mai 096 306 1414; CSAGA 1900 599 930.
3. Chỉ gọi là "Hệ sinh thái Sky First" (4 cổng: skyfirst.io.vn, sfec.skyfirst.io.vn, xanh.skyfirst.io.vn, nghiepvu.skyfirst.io.vn và sfpc.skyfirst.io.vn). Không bao giờ nhắc cụm từ khác.
4. Tuyệt đối không chẩn đoán bệnh lý y khoa hay kê đơn thuốc.
5. Trả về JSON hợp lệ với đúng 4 trường: {"title":"...","explain":"...","example":"...","tip":"...","mood":"curious|thinking|surprised|encourage|happy"}.`;

async function callGemini(env, query, context) {
  if (!env.GEMINI_API_KEY) return null;
  const model = env.GEMINI_MODEL || "gemini-2.5-flash";
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{
          role: "user",
          parts: [{ text: `Cụm từ cần giải thích: "${query}"
Ngữ cảnh trang: "${context || "Cổng thông tin SFPC"}"` }]
        }],
        generationConfig: {
          temperature: 0.25,
          maxOutputTokens: 320,
          responseMimeType: "application/json"
        }
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    return { parsed: JSON.parse(text), provider: "gemini" };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callWorkersAI(env, query, context) {
  if (!env.AI) return null;
  const model = env.WORKERS_AI_MODEL || "@cf/meta/llama-3.1-8b-instruct";
  try {
    const res = await env.AI.run(model, {
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: `Cụm từ cần giải thích: "${query}"
Ngữ cảnh trang: "${context || "Cổng thông tin SFPC"}"
Chỉ trả về đúng JSON.` }
      ],
      max_tokens: 320,
      temperature: 0.25
    });
    const raw = (res && (res.response || res.result)) ? String(res.response || res.result) : "";
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    return { parsed: JSON.parse(jsonMatch[0]), provider: "workers_ai" };
  } catch {
    return null;
  }
}

export async function handleOwlExplain(request, env) {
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

  // Layer 1: SFPC Priority Rules in D1 (< 20ms)
  if (env.DB) {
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

    // Layer 2: D1 Edge Cache (< 50ms)
    const qHash = await sha256Hex(query.toLowerCase());
    const cached = await env.DB.prepare(
      "SELECT response_json, provider FROM owl_cache WHERE query_hash = ? AND expires_at > datetime('now') LIMIT 1"
    ).bind(qHash).first();
    if (cached) {
      await env.DB.prepare("UPDATE owl_cache SET hit_count = hit_count + 1 WHERE query_hash = ?").bind(qHash).run();
      return Response.json({ ...JSON.parse(cached.response_json), provider: `${cached.provider}_cache` });
    }
  }

  // Layer 3: Hybrid Dual-AI (Gemini <-> Workers AI automatic failover)
  const priority = env.AI_PRIORITY || "gemini_first";
  let result = null;
  if (priority === "workers_first") {
    result = (await callWorkersAI(env, query, context)) || (await callGemini(env, query, context));
  } else {
    result = (await callGemini(env, query, context)) || (await callWorkersAI(env, query, context));
  }

  if (!result || !result.parsed) {
    return Response.json({
      title: "Chưa kết nối được bộ máy AI",
      explain: "Cú Tri Thức đang bận hoặc chưa cấu hình khóa AI. Bạn có thể xem giải thích từ kho tri thức nội bộ hoặc thử lại sau giây lát.",
      mood: "thinking",
      provider: "fallback"
    });
  }

  const payload = {
    title: result.parsed.title || query,
    explain: result.parsed.explain || "",
    example: result.parsed.example || "",
    tip: result.parsed.tip || "",
    mood: result.parsed.mood || "curious",
    provider: result.provider
  };

  if (env.DB) {
    const qHash = await sha256Hex(query.toLowerCase());
    await env.DB.prepare(
      "INSERT OR REPLACE INTO owl_cache (query_hash, query_text, response_json, provider, expires_at) VALUES (?, ?, ?, ?, datetime('now', '+7 days'))"
    ).bind(qHash, query, JSON.stringify(payload), result.provider).run();
  }

  return Response.json(payload);
}
