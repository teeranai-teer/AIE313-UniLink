const ALLOWED_VIEWS = [
  "v_chat_user_posts",
  "v_chat_post_likes",
  "v_chat_report_status",
  "v_chat_report_reason",
  "v_chat_message_types",
  "v_chat_attachment_stats",
];

// ฟังก์ชัน/คำที่อนุญาตให้ตามหลังด้วย "(" ใน SQL (ตัวอื่นถูกปฏิเสธ เช่น pg_sleep)
const ALLOWED_CALLS = new Set([
  "count", "sum", "avg", "min", "max", "round", "nullif", "coalesce",
  "stddev_samp", "stddev_pop", "var_samp", "var_pop", "cast",
  "in", "and", "or", "on", "as", "where", "having", "by", "from", "join",
  "select", "not", "distinct", "case", "when", "then", "else", "between", "over", "desc", "asc",
]);

// ---------- ตัวตรวจ SQL ----------
// คืนค่า { ok: true, sql } หรือ { ok: false, reason }
function validateSql(raw: unknown): { ok: true; sql: string } | { ok: false; reason: string } {
  if (typeof raw !== "string") return { ok: false, reason: "ไม่มี SQL" };
  let sql = raw.trim().replace(/;+\s*$/, "").trim(); // ตัด ; ท้ายสุดได้ 1 ชุด
  if (!sql) return { ok: false, reason: "SQL ว่าง" };
  if (sql.length > 2000) return { ok: false, reason: "SQL ยาวเกินไป" };
  if (sql.includes(";")) return { ok: false, reason: "ห้ามมีหลายคำสั่ง" };
  if (/--|\/\*|\*\//.test(sql)) return { ok: false, reason: "ห้ามมี comment" };
  if (!/^select\s/i.test(sql)) return { ok: false, reason: "ต้องขึ้นต้นด้วย SELECT" };

  const banned =
    /\b(insert|update|delete|drop|alter|create|grant|revoke|truncate|copy|call|execute|do|set|reset|into|pg_\w+|information_schema|current_setting|lo_\w+)\b/i;
  const hit = sql.match(banned);
  if (hit) return { ok: false, reason: `มีคำที่ไม่อนุญาต: ${hit[0]}` };

  // ตารางที่อยู่หลัง FROM / JOIN ต้องเป็น v_chat_* เท่านั้น (ห้าม schema.prefix)
  const fromRe = /\b(?:from|join)\s+([a-z_][a-z0-9_.]*)/gi;
  let m: RegExpExecArray | null;
  let found = 0;
  while ((m = fromRe.exec(sql)) !== null) {
    found++;
    const name = m[1].toLowerCase();
    if (!ALLOWED_VIEWS.includes(name)) {
      return { ok: false, reason: `ใช้ได้เฉพาะ View ที่กำหนด (พบ: ${name})` };
    }
  }
  if (found === 0) return { ok: false, reason: "ไม่พบ FROM ที่เป็น View ที่อนุญาต" };
  // ห้ามต่อตารางด้วยจุลภาค (FROM a, b) เพราะตารางที่สองจะหลุดการตรวจข้างบน ให้ใช้ INNER JOIN แทน
  if (/\bfrom\s+[a-z_][a-z0-9_]*(?:\s+(?:as\s+)?[a-z_][a-z0-9_]*)?\s*,/i.test(sql)) {
    return { ok: false, reason: "ห้ามใช้ FROM a, b ให้ใช้ INNER JOIN" };
  }

  // ชื่อที่ตามด้วย "(" ต้องอยู่ในรายการอนุญาต (กัน pg_sleep, generate_series ฯลฯ)
  const callRe = /([a-z_][a-z0-9_]*)\s*\(/gi;
  while ((m = callRe.exec(sql)) !== null) {
    if (!ALLOWED_CALLS.has(m[1].toLowerCase())) {
      return { ok: false, reason: `ไม่อนุญาตฟังก์ชัน: ${m[1]}` };
    }
  }
  return { ok: true, sql };
}


export { validateSql };
