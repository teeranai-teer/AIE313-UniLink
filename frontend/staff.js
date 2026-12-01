// UniLink Staff — แดชบอร์ดแยกสำหรับ Moderator และ Admin (เรียก Supabase ผ่าน fetch() เหมือน app.js)
// การจัดการรายงาน โพสต์ และบทบาท เรียกฟังก์ชันที่ตรวจสิทธิ์ใน 05_replies_and_moderation.sql

const CFG = window.APP_CONFIG;
const REST = CFG.SUPABASE_URL + "/rest/v1/";
const AUTH = CFG.SUPABASE_URL + "/auth/v1/";
const STATUS_TH = { pending: "รอตรวจ", reviewing: "กำลังตรวจ", resolved: "ปิดเรื่องแล้ว", dismissed: "ยกเลิก" };
const ROLE_TH = { user: "ผู้ใช้", moderator: "Moderator", admin: "Admin" };
const moderationPages = [["reports", "flag", "รายงาน"], ["posts", "edit", "โพสต์ที่ถูกรายงาน"], ["history", "clock", "ประวัติรายงาน"]];
const PAGES = {
  moderator: [["overview", "chart", "ภาพรวม"], ...moderationPages],
  admin: [["overview", "chart", "ภาพรวม"], ...moderationPages, ["all-posts", "list", "จัดการโพสต์ทั้งหมด"], ["users", "users", "ผู้ใช้"], ["students", "check", "ยืนยันนักศึกษา"], ["system", "shield", "ระบบ"], ["audit", "list", "Audit log"]]
};
let session = null, me = null, page = "overview";

const $ = (id) => document.getElementById(id);
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) { if (kid === null || kid === undefined || kid === false) continue; el.append(kid.nodeType ? kid : document.createTextNode(String(kid))); }
  return el;
}
function toast(msg, isErr = false) { const t = $("toast"); t.textContent = msg; t.className = isErr ? "err" : ""; t.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 3500); }
const utc = (s) => new Date(s + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? "" : "Z"));
const fmt = (s) => (s ? utc(s).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "");
function loadSession() { try { return JSON.parse(localStorage.getItem("unilink_session")); } catch (e) { return null; } }
function saveSession() { try { localStorage.setItem("unilink_session", JSON.stringify(session)); } catch (e) { /* ข้าม */ } }
const goLogin = () => { location.href = "index.html"; };

async function refreshToken() {
  if (!session || !session.refresh_token) return false;
  const res = await fetch(AUTH + "token?grant_type=refresh_token", { method: "POST", headers: { "Content-Type": "application/json", apikey: CFG.SUPABASE_KEY }, body: JSON.stringify({ refresh_token: session.refresh_token }) });
  if (!res.ok) return false;
  const d = await res.json();
  session = { access_token: d.access_token, refresh_token: d.refresh_token, uid: d.user.id };
  saveSession();
  return true;
}
async function api(path, method = "GET", body = null, retry = true) {
  const headers = { apikey: CFG.SUPABASE_KEY, "Content-Type": "application/json", Authorization: "Bearer " + session.access_token };
  if (method !== "GET" && method !== "DELETE") headers.Prefer = "return=representation";
  const res = await fetch(REST + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401 && retry && (await refreshToken())) return api(path, method, body, false);
  if (res.status === 401) { goLogin(); throw new Error("หมดเวลาเข้าสู่ระบบ"); }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(res.status === 403 || (data && data.code === "42501") ? "ไม่มีสิทธิ์ทำรายการนี้" : (data && (data.message || data.hint)) || "เกิดข้อผิดพลาด (" + res.status + ")");
  return data;
}

/* ---------- ชิ้นส่วนกราฟ (HTML/SVG ล้วน สีเดียวตามธีม) ---------- */
function tip(ev, text) {
  let t = document.querySelector(".tip");
  if (!t) { t = h("div", { class: "tip" }); document.body.append(t); }
  t.textContent = text; t.style.left = ev.clientX + 12 + "px"; t.style.top = ev.clientY + 12 + "px"; t.hidden = false;
}
const tipOff = () => { const t = document.querySelector(".tip"); if (t) t.hidden = true; };

// แท่งแนวนอน: ป้ายชื่อและตัวเลขอยู่ติดแท่ง ไม่ต้องดูจากสี
function hbars(rows) {
  if (!rows.length) return h("div", { class: "empty" }, "ไม่มีข้อมูล");
  const max = Math.max(1, ...rows.map((r) => r.value));
  return h("div", {}, rows.map((r) => h("div", { class: "hbar", onmousemove: (e) => tip(e, r.label + ": " + r.value.toLocaleString("th-TH")), onmouseleave: tipOff },
    h("span", { class: "lbl", title: r.label }, r.label), h("div", { class: "track" }, h("div", { class: "fill", style: "width:" + (r.value / max * 100).toFixed(1) + "%" })), h("span", { class: "val" }, r.value.toLocaleString("th-TH")))));
}
// เส้นตามเวลา: จุดละวัน ป้ายแกนไม่กี่จุด ชี้เมาส์เพื่อดูค่า
function lineChart(points, wide) {
  const W = wide ? 920 : 560, H = wide ? 210 : 190, L = 34, R = 10, T = 12, B = 26;
  const max = Math.max(1, ...points.map((p) => p.value));
  const top = max <= 4 ? 4 : Math.ceil(max / 4) * 4;
  const x = (i) => L + (points.length === 1 ? 0 : i * (W - L - R) / (points.length - 1));
  const y = (v) => T + (H - T - B) * (1 - v / top);
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("class", "line"); svg.setAttribute("role", "img");
  const el = (n, a, txt) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (txt !== undefined) e.textContent = txt; svg.append(e); return e; };
  for (let k = 0; k <= 4; k++) { const v = top * k / 4; el("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), class: "grid" }); el("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, String(Math.round(v))); }
  const every = Math.ceil(points.length / 5);
  points.forEach((p, i) => { if (i % every === 0 || i === points.length - 1) el("text", { x: x(i), y: H - 8, "text-anchor": "middle" }, p.label); });
  el("polyline", { class: "ln", points: points.map((p, i) => x(i) + "," + y(p.value)).join(" ") });
  points.forEach((p, i) => {
    const g = el("circle", { cx: x(i), cy: y(p.value), r: 4, class: "pt" });
    const hit = el("rect", { x: x(i) - (W - L - R) / (2 * Math.max(1, points.length - 1)), y: T, width: (W - L - R) / Math.max(1, points.length - 1), height: H - T - B, class: "hit" });
    hit.addEventListener("mousemove", (e) => { g.setAttribute("r", 6); tip(e, p.full + ": " + p.value.toLocaleString("th-TH")); });
    hit.addEventListener("mouseleave", () => { g.setAttribute("r", 4); tipOff(); });
  });
  return svg;
}
// การ์ดกราฟ + ปุ่มสลับเป็นตาราง (อ่านค่าได้โดยไม่ต้องใช้สี)
function chartCard(title, note, chart, tableRows, wide) {
  const body = h("div", {}, chart); let asTable = false;
  const btn = h("button", { class: "small ghost", type: "button", onclick: () => {
    asTable = !asTable; btn.textContent = asTable ? "กราฟ" : "ตาราง";
    body.replaceChildren(asTable ? h("div", { class: "scroll chart-table" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "รายการ"), h("th", {}, "จำนวน"))), h("tbody", {}, tableRows.map((r) => h("tr", {}, h("td", {}, r.full || r.label), h("td", {}, r.value)))))) : chart);
  } }, "ตาราง");
  return h("div", { class: "card" + (wide ? " wide" : "") }, h("div", { class: "chart-head" }, h("h3", {}, title), btn), note ? h("p", { class: "chart-note" }, note) : null, body);
}
const kpi = (n, label) => h("div", { class: "kpi" }, h("b", {}, Number(n).toLocaleString("th-TH")), h("span", {}, label));
const naBox = (t) => h("div", { class: "na-box" }, h("span", { class: "badge" }, "NOT AVAILABLE"), " ", t);

// นับตามวัน 14 วันล่าสุด (เวลาท้องถิ่น)
function perDay(rows, key, days = 14) {
  const out = [], now = new Date();
  for (let i = days - 1; i >= 0; i--) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i); out.push({ d, value: 0, label: d.getDate() + "/" + (d.getMonth() + 1), full: d.toLocaleDateString("th-TH", { dateStyle: "medium" }) }); }
  for (const r of rows) { if (!r[key]) continue; const t = utc(r[key]); const p = out.find((o) => o.d.toDateString() === new Date(t.getFullYear(), t.getMonth(), t.getDate()).toDateString()); if (p) p.value++; }
  return out;
}
const countBy = (rows, fn) => { const m = new Map(); for (const r of rows) { const k = fn(r); m.set(k, (m.get(k) || 0) + 1); } return [...m].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value); };

/* ---------- ข้อมูล ---------- */
const getReports = () => api("report?select=report_id,reported_by,post_id,comment_id,message_id,reason,status,created_at,updated_at&order=created_at.desc&limit=1000");
const getUsers = () => api("users?select=user_id,username,first_name,last_name,role,created_at&order=created_at.desc&limit=1000");
const targetOf = (r) => (r.post_id ? "โพสต์ #" + r.post_id : r.comment_id ? "คอมเมนต์ #" + r.comment_id : "ข้อความ #" + r.message_id);
const staffPostFields = "post?select=post_id,content,moderation_hidden_at,author:users(username)";
const getReportedPosts = (ids) => ids.length
  ? api(staffPostFields + "&post_id=in.(" + ids.join(",") + ")") : [];

/* ---------- หน้า Moderator ---------- */
async function viewModOverview(box) {
  const reps = await getReports();
  const st = ["pending", "reviewing", "resolved", "dismissed"].map((s) => ({ label: STATUS_TH[s], value: reps.filter((r) => r.status === s).length }));
  box.append(h("div", { class: "kpis" }, kpi(reps.length, "รายงานทั้งหมด"), kpi(st[0].value, "รอตรวจ"), kpi(st[1].value, "กำลังตรวจ"), kpi(st[2].value + st[3].value, "ปิดแล้ว")),
    h("div", { class: "grid" },
      chartCard("รายงานแยกตามสถานะ", "ทั้งระบบ", hbars(st), st),
      chartCard("เหตุผลที่ถูกรายงานบ่อย", "เรียงมากไปน้อย", hbars(countBy(reps, (r) => r.reason).slice(0, 8)), countBy(reps, (r) => r.reason)),
      chartCard("รายงานใหม่ต่อวัน", "14 วันล่าสุด", lineChart(perDay(reps, "created_at"), true), perDay(reps, "created_at"), true)));
}
async function runStaffAction(button, endpoint, payload, success) {
  const group = button.closest(".act-row");
  const buttons = group ? [...group.querySelectorAll("button")] : [button];
  for (const control of buttons) control.disabled = true;
  try {
    await api("rpc/" + endpoint, "POST", payload);
    toast(success);
    await render();
  } catch (e) { toast(e.message, true); }
  finally { for (const control of buttons) control.disabled = false; }
}

function deletePostButton(post) {
  return h("button", { class: "small danger", type: "button", onclick: (event) => {
    if (!confirm("ลบโพสต์ #" + post.post_id + " ถาวรหรือไม่? คอมเมนต์และรายงานของโพสต์จะถูกลบด้วย")) return;
    runStaffAction(event.currentTarget, "staff_delete_post", { post_key: post.post_id }, "ลบโพสต์ถาวรแล้ว");
  } }, "ลบถาวร");
}

function reportStatusButton(report, next, label, primary = false) {
  return h("button", { class: "small" + (primary ? " primary" : ""), type: "button",
    onclick: (event) => runStaffAction(event.currentTarget, "staff_set_report_status", {
      report_key: report.report_id, previous_status: report.status, next_status: next
    }, "อัปเดตสถานะรายงานแล้ว") }, label);
}
async function viewReports(box, onlyOpen) {
  const reps = (await getReports()).filter((r) => (onlyOpen ? ["pending", "reviewing"].includes(r.status) : ["resolved", "dismissed"].includes(r.status)));
  const postIds = [...new Set(reps.map((r) => r.post_id).filter(Boolean))];
  const [us, ps] = await Promise.all([getUsers(), getReportedPosts(postIds)]);
  const un = new Map(us.map((u) => [u.user_id, u.username])), pm = new Map(ps.map((p) => [p.post_id, p]));
  box.append(h("div", { class: "card" }, h("h3", {}, onlyOpen ? "คิวรายงานที่ต้องตรวจ (" + reps.length + ")" : "ประวัติการปิดเรื่อง (" + reps.length + ")"),
    reps.length === 0 ? h("div", { class: "empty" }, "ไม่มีรายการ") : h("div", { class: "scroll" }, h("table", {},
      h("thead", {}, h("tr", {}, ["#", "เป้าหมาย", "ผู้รายงาน", "เหตุผล", "สถานะ", "เวลาที่รายงาน", onlyOpen ? "จัดการ" : "อัปเดตล่าสุด"].map((t) => h("th", {}, t)))),
      h("tbody", {}, reps.slice(0, 100).map((r) => h("tr", {},
        h("td", {}, r.report_id),
        h("td", {}, targetOf(r), pm.get(r.post_id) ? h("div", { class: "muted" }, (pm.get(r.post_id).content || "").slice(0, 60)) : null),
        h("td", {}, un.get(r.reported_by) || r.reported_by), h("td", {}, r.reason),
        h("td", {}, h("span", { class: "st" }, STATUS_TH[r.status] || r.status)), h("td", {}, fmt(r.created_at)),
        onlyOpen ? h("td", {}, h("div", { class: "act-row" },
          r.status === "pending" ? reportStatusButton(r, "reviewing", "เริ่มตรวจ") : null,
          reportStatusButton(r, "resolved", "ปิดเรื่อง", true),
          reportStatusButton(r, "dismissed", "ยกเลิกรายงาน"))) : h("td", {}, fmt(r.updated_at)))))))));
}
async function viewReportedPosts(box) {
  const reps = (await getReports()).filter((r) => r.post_id);
  const rows = countBy(reps, (r) => "โพสต์ #" + r.post_id).slice(0, 10);
  const ids = [...new Set(reps.map((r) => r.post_id))];
  const [reported, hidden] = await Promise.all([
    getReportedPosts(ids),
    api(staffPostFields + "&moderation_hidden_at=not.is.null&order=moderation_hidden_at.desc")
  ]);
  const cnt = new Map(countBy(reps, (r) => r.post_id).map((x) => [x.label, x.value]));
  const hiddenIds = new Set(hidden.map((post) => post.post_id));
  const ps = [...hidden, ...reported.filter((post) => !hiddenIds.has(post.post_id))
    .sort((a, b) => cnt.get(b.post_id) - cnt.get(a.post_id)).slice(0, 50)];
  box.append(h("div", { class: "grid" }, chartCard("โพสต์ที่ถูกรายงานบ่อย", "10 อันดับแรก", hbars(rows), rows)),
    h("div", { class: "card" }, h("h3", {}, "โพสต์ที่ถูกรายงานและโพสต์ที่ซ่อน"),
      !ps.length ? h("p", { class: "empty" }, "ไม่มีโพสต์ที่ต้องจัดการ") :
        h("div", { class: "scroll" }, h("table", {},
          h("thead", {}, h("tr", {}, ["โพสต์", "เจ้าของ", "เนื้อหา", "ครั้งที่ถูกรายงาน", "สถานะ", "จัดการ"].map((t) => h("th", {}, t)))),
          h("tbody", {}, ps.map((post) => {
            const isHidden = Boolean(post.moderation_hidden_at);
            return h("tr", {}, h("td", {}, "#" + post.post_id), h("td", {}, post.author?.username),
              h("td", { class: "reported-content" }, post.content), h("td", {}, cnt.get(post.post_id) || 0),
              h("td", {}, h("span", { class: "st" }, isHidden ? "ซ่อนแล้ว" : "แสดงในฟีด")),
              h("td", {}, h("div", { class: "act-row" }, h("button", { class: "small", type: "button",
                onclick: (event) => runStaffAction(event.currentTarget, "staff_set_post_hidden", {
                  post_key: post.post_id, hide_post: !isHidden
                }, isHidden ? "คืนโพสต์ให้แสดงแล้ว" : "ซ่อนโพสต์แล้ว") }, isHidden ? "คืนโพสต์" : "ซ่อนโพสต์"),
                deletePostButton(post))));
          }))))));
}

/* ---------- หน้า Admin ---------- */
let adminPostId = "";
async function viewAllPosts(box) {
  const input = h("input", { type: "number", min: "1", max: "2147483647", step: "1", value: adminPostId });
  box.append(h("h2", {}, "จัดการโพสต์ทั้งหมด"),
    h("form", { class: "card", onsubmit: (event) => {
      event.preventDefault();
      adminPostId = input.value;
      render();
    } }, h("label", {}, "ค้นหาด้วยหมายเลขโพสต์", input),
    h("button", { class: "small", type: "submit" }, "ค้นหา")));
  const posts = await api(staffPostFields + (adminPostId ? "&post_id=eq." + adminPostId : "&order=post_id.desc&limit=50"));
  if (!posts.length) box.append(h("p", { class: "empty" }, "ไม่พบโพสต์"));
  for (const post of posts) {
    box.append(h("article", { class: "card" },
      h("strong", {}, "#" + post.post_id + " · " + (post.author?.username || "ผู้ใช้")),
      h("p", { class: "reported-content" }, post.content),
      deletePostButton(post)));
  }
}

async function viewStudents(box) {
  const pending = await api("rpc/pending_student_accounts");
  box.append(h("h2", {}, "ตรวจยืนยันสถานะนักศึกษา"));
  if (!pending.length) box.append(h("p", { class: "empty" }, "ไม่มีบัญชีรอตรวจ"));
  for (const user of pending) {
    box.append(h("article", { class: "card" },
      h("strong", {}, user.first_name + " " + user.last_name),
      h("p", { class: "muted" }, user.email + (user.email_confirmed ? " · ยืนยันอีเมลแล้ว" : " · รอยืนยันอีเมล")),
      h("div", { class: "act-row" }, [["verified", "ยืนยัน"], ["rejected", "ปฏิเสธ"]].map(([decision, label]) =>
        h("button", { class: decision === "verified" ? "small primary" : "small", type: "button",
          disabled: decision === "verified" && !user.email_confirmed,
          onclick: (event) => runStaffAction(event.currentTarget, "staff_set_student_status",
            { student_key: user.user_id, decision }, "บันทึกผลตรวจแล้ว") }, label)))));
  }
}

async function viewAdminOverview(box) {
  const [us, ps, reps] = await Promise.all([getUsers(), api("post?select=post_id,created_at&order=created_at.desc&limit=1000"), getReports()]);
  const roles = countBy(us, (u) => ROLE_TH[u.role] || u.role);
  box.append(h("div", { class: "kpis" }, kpi(us.length, "ผู้ใช้ทั้งหมด"), kpi(ps.length, "โพสต์"), kpi(reps.filter((r) => r.status === "pending").length, "รายงานรอตรวจ")),
    h("div", { class: "grid" }, chartCard("โพสต์ใหม่ต่อวัน", "14 วันล่าสุด", lineChart(perDay(ps, "created_at"), true), perDay(ps, "created_at"), true),
      chartCard("ผู้ใช้แยกตามบทบาท", "", hbars(roles), roles),
      chartCard("ผู้ใช้ใหม่ต่อวัน", "14 วันล่าสุด", lineChart(perDay(us, "created_at")), perDay(us, "created_at"))));
}
async function viewUsers(box) {
  const us = await getUsers();
  box.append(h("div", { class: "card" }, h("h3", {}, "ผู้ใช้ (" + us.length + ")"), h("p", { class: "chart-note" }, "ไม่แสดงอีเมล"),
    h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["ชื่อผู้ใช้", "ชื่อ", "บทบาท", "สมัครเมื่อ", "จัดการบทบาท"].map((t) => h("th", {}, t)))),
      h("tbody", {}, us.slice(0, 200).map((u) => h("tr", {}, h("td", {}, "@" + u.username),
        h("td", {}, [u.first_name, u.last_name].filter(Boolean).join(" ")),
        h("td", {}, ROLE_TH[u.role] || u.role), h("td", {}, fmt(u.created_at)),
        h("td", {}, u.role === "admin" ? "—" : userRoleButton(u)))))))));
}

function userRoleButton(user) {
  const next = user.role === "moderator" ? "user" : "moderator";
  const label = next === "moderator" ? "แต่งตั้ง Moderator" : "คืนบทบาทผู้ใช้";
  return h("button", { class: "small", type: "button", onclick: (event) => {
    if (!confirm(label + " สำหรับ @" + user.username + " ?")) return;
    runStaffAction(event.currentTarget, "staff_set_user_role", {
      user_key: user.user_id, previous_role: user.role, next_role: next
    }, "อัปเดตบทบาทแล้ว");
  } }, label);
}
async function viewSystem(box) {
  const [tops, likes, att] = await Promise.all([api("v_user_post_count?select=username,total_posts&order=total_posts.desc&limit=8"), api("v_post_like_count?select=post_id,author,total_likes&order=total_likes.desc&limit=8"), api("v_attachment_stats?select=file_type,total_files&order=total_files.desc")]);
  const r1 = tops.map((r) => ({ label: r.username, value: Number(r.total_posts) })), r2 = likes.map((r) => ({ label: "#" + r.post_id + " โดย " + r.author, value: Number(r.total_likes) }));
  box.append(h("div", { class: "grid" }, chartCard("ผู้ใช้ที่โพสต์มากที่สุด", "8 อันดับแรก", hbars(r1), r1), chartCard("โพสต์ที่ได้ถูกใจมากที่สุด", "8 อันดับแรก", hbars(r2), r2)),
    h("div", { class: "grid" }, naBox("สถิติข้อความ/ไฟล์แนบทั้งระบบ — view เดิมเห็นเฉพาะห้องแชทของผู้ที่ล็อกอิน (RLS) จึงไม่ใช่ข้อมูลทั้งระบบ"), naBox("สถิติการใช้งาน (active users) และประวัติการค้นหา — ไม่มีตารางรองรับ")));
}
async function viewAudit(box) {
  try {
    const rows = await api("audit_log?select=log_id,user_id,action,target_type,target_id,created_at&order=created_at.desc&limit=200");
    if (!rows.length) { box.append(h("p", { class: "empty" }, "ยังไม่มีประวัติการจัดการ")); return; }
    const acts = countBy(rows, (r) => r.action);
    box.append(h("div", { class: "grid" }, chartCard("การกระทำแยกตามประเภท", "200 รายการล่าสุด", hbars(acts), acts)),
      h("div", { class: "card" }, h("h3", {}, "รายการล่าสุด"), h("div", { class: "scroll" }, h("table", {}, h("thead", {}, h("tr", {}, ["เวลา", "ผู้ทำ", "การกระทำ", "เป้าหมาย"].map((t) => h("th", {}, t)))),
        h("tbody", {}, rows.slice(0, 100).map((r) => h("tr", {}, h("td", {}, fmt(r.created_at)), h("td", {}, "user #" + r.user_id), h("td", {}, r.action), h("td", {}, (r.target_type || "") + (r.target_id ? " #" + r.target_id : "")))))))));
  } catch (e) { box.append(naBox("อ่าน audit_log ไม่ได้: " + e.message)); }
}

/* ---------- เริ่มทำงาน ---------- */
const moderationViews = { reports: (box) => viewReports(box, true), posts: viewReportedPosts, history: (box) => viewReports(box, false) };
const VIEWS = {
  moderator: { overview: viewModOverview, ...moderationViews },
  admin: { overview: viewAdminOverview, ...moderationViews, "all-posts": viewAllPosts, users: viewUsers, students: viewStudents, system: viewSystem, audit: viewAudit }
};
let renderRequest = 0;
async function render() {
  const request = ++renderRequest;
  const box = $("staff-view"); box.replaceChildren(h("p", { class: "muted" }, "กำลังโหลด..."));
  document.querySelectorAll(".staff-nav .side-link").forEach((b) => b.classList.toggle("active", b.dataset.p === page));
  const next = h("div", {});
  try { await VIEWS[me.role][page](next); } catch (e) { next.replaceChildren(naBox(e.message)); }
  if (request === renderRequest) box.replaceChildren(next);
}
async function start() {
  document.addEventListener("unilink:theme", () => { if (me) render(); }); // กราฟอ่านสีจากธีม จึงวาดใหม่เมื่อสลับธีม
  session = loadSession();
  if (!session) return goLogin();
  try {
    const rows = await api("users?select=user_id,username,role&auth_id=eq." + session.uid);
    if (!rows.length || !PAGES[rows[0].role]) return goLogin(); // ไม่ใช่ staff -> กลับหน้าหลัก (สิทธิ์จริงยังตรวจที่ RLS)
    me = rows[0];
    $("whoami").textContent = me.username; $("role-badge").textContent = ROLE_TH[me.role];
    $("staff-nav").replaceChildren(...PAGES[me.role].map(([id, ic, label]) => h("button", { class: "side-link", "data-p": id, type: "button", onclick: () => { page = id; render(); } }, window.UI.icon(ic, 18), h("span", {}, label))));
    await render();
  } catch (e) { toast(e.message, true); }
}
start();
