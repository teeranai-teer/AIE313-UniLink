// UniLink — เว็บแอปเรียก Supabase ผ่าน REST API ด้วย fetch() ตามบทที่ 12 (ไม่ใช้ไลบรารีเสริม)
//   ตาราง/View  : {SUPABASE_URL}/rest/v1/<ชื่อ>        (Data API / PostgREST ตามบทที่ 9)
//   เข้าสู่ระบบ  : {SUPABASE_URL}/auth/v1/...           (Supabase Auth)
// [นอกสไลด์] Supabase Auth ผ่าน REST และการแนบ JWT ใน header Authorization: Bearer
// v3.0: ปรับเฉพาะส่วนแสดงผล (DOM/UI) — การเรียก API, Authentication และสิทธิ์ยังเป็นตรรกะเดิม
//       ไอคอน/ธีม/เมนู dropdown อยู่ใน ui.js

const CFG = window.APP_CONFIG;
const REST = CFG.SUPABASE_URL + "/rest/v1/";
const AUTH = CFG.SUPABASE_URL + "/auth/v1/";
const STAFF_ROLES = ["admin", "moderator"];
const ROLE_TH = { user: "ผู้ใช้", moderator: "Moderator", admin: "Admin" };
const PAGE_IDS = ["page-auth", "page-profile", "page-feed", "page-dashboard", "page-chat", "page-people", "page-myprofile", "page-member", "page-notifications", "page-settings"];

let session = null;      // { access_token, refresh_token, uid }
let me = null;           // แถวของตัวเองในตาราง users
let myLikes = new Set(); // post_id ที่ฉันกดถูกใจ
let editingPostId = null;
let authMode = "login";
let openComments = new Set(); // โพสต์ที่เปิดส่วนความคิดเห็นอยู่ (จำไว้ตอนวาดฟีดใหม่)
let justLikedId = null;       // ใช้เล่นแอนิเมชันหัวใจครั้งเดียว

/* ---------- เครื่องมือเล็ก ๆ ---------- */
const $ = (id) => document.getElementById(id);
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid))); // textContent ป้องกัน XSS
  }
  return el;
}
const ico = (name, size) => window.UI.icon(name, size);
function toast(msg, isErr = false) {
  const t = $("toast");
  t.textContent = msg;
  t.className = isErr ? "err" : "";
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => (t.hidden = true), 3500);
}
// คอลัมน์เวลาในฐานข้อมูลเป็น timestamp without time zone (เก็บเป็น UTC) API ส่งมาไม่มีโซนเวลา จึงต่อ Z ก่อนแปลงเป็นเวลาท้องถิ่น
const fmt = (s) => (s ? new Date(s + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? "" : "Z")).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" }) : "");
const initialOf = (t) => String(t || "U").trim().charAt(0).toUpperCase() || "U";
const fullName = (u) => [u?.first_name, u?.last_name].filter(Boolean).join(" ") || u?.username || "ผู้ใช้งาน";
function setBusy(btn, busy) { if (!btn) return; btn.classList.toggle("loading", busy); btn.disabled = busy; btn.setAttribute("aria-busy", String(busy)); }
function saveSession() { try { localStorage.setItem("unilink_session", JSON.stringify(session)); } catch (e) { /* ใช้ไม่ได้ก็ข้าม */ } }
function loadSession() { try { return JSON.parse(localStorage.getItem("unilink_session")); } catch (e) { return null; } }
function clearSession() { session = null; try { localStorage.removeItem("unilink_session"); } catch (e) { /* ข้าม */ } }

/* ---------- เรียก API ---------- */
async function refreshToken() {
  if (!session || !session.refresh_token) return false;
  const res = await fetch(AUTH + "token?grant_type=refresh_token", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: CFG.SUPABASE_KEY },
    body: JSON.stringify({ refresh_token: session.refresh_token })
  });
  if (!res.ok) return false;
  const d = await res.json();
  session = { access_token: d.access_token, refresh_token: d.refresh_token, uid: d.user.id };
  saveSession();
  return true;
}

// เรียกตาราง/View: api("post?select=*", "GET") ; คืนข้อมูล JSON (หรือ null ถ้าไม่มีเนื้อหา)
async function api(path, method = "GET", body = null, retry = true, prefer = null) {
  const headers = { apikey: CFG.SUPABASE_KEY, "Content-Type": "application/json" };
  if (session) headers.Authorization = "Bearer " + session.access_token;
  if (method !== "GET" && (method !== "DELETE" || prefer)) headers.Prefer = prefer || "return=representation";
  const res = await fetch(REST + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401 && retry && (await refreshToken())) return api(path, method, body, false, prefer);
  if (res.status === 401) { clearSession(); showAuth(); throw new Error("หมดเวลาเข้าสู่ระบบ กรุณาเข้าสู่ระบบอีกครั้ง"); }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const msg = (data && (data.message || data.hint)) || "เกิดข้อผิดพลาด (" + res.status + ")";
    const error = new Error(res.status === 403 || data?.code === "42501" ? "ไม่มีสิทธิ์ทำรายการนี้" : msg);
    error.code = data?.code;
    throw error;
  }
  return data;
}

async function authCall(endpoint, payload) {
  const res = await fetch(AUTH + endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: CFG.SUPABASE_KEY },
    body: JSON.stringify(payload)
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.msg || d.error_description || d.message || "ดำเนินการไม่สำเร็จ");
  return d;
}

/* ---------- หน้าจอ ---------- */
function setChrome(visible) {
  for (const id of ["topbar", "left-sidebar", "right-sidebar", "bottom-nav"]) $(id).hidden = !visible;
  $("mobile-sheet").hidden = true;
  if (!visible) document.querySelectorAll(".js-chat-dot").forEach((dot) => { dot.hidden = true; });
}
function showOnly(pageId) {
  if (pageId !== "page-feed") closeQuickChat(false);
  if (pageId === "page-feed" || pageId === "page-myprofile") {
    const composer = $("form-post");
    const slot = $(pageId === "page-feed" ? "feed-composer-slot" : "profile-composer-slot");
    if (composer.parentElement !== slot) slot.append(composer);
    if (pageId === "page-feed") filterLoadedPosts();
    else composer.hidden = false;
  }
  for (const id of PAGE_IDS) $(id).hidden = id !== pageId;
  document.querySelectorAll(".tab[data-page], .left-sidebar [data-page], .bottom-nav [data-page]").forEach((b) => {
    const on = "page-" + b.dataset.page === pageId;
    b.classList.toggle("active", on);
    if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  $("mobile-sheet").hidden = true; $("btn-more").setAttribute("aria-expanded", "false");
  window.scrollTo(0, 0);
}
function showAuth() { setChrome(false); showOnly("page-auth"); }
function showProfileForm() { setChrome(false); showOnly("page-profile"); }
function isStaff() { return !!me && STAFF_ROLES.includes(me.role); }

async function enterApp() {
  setChrome(true);
  const name = fullName(me), initial = initialOf(me.first_name || me.username);
  $("whoami").textContent = me.first_name || me.username;
  $("menu-name").textContent = name;
  $("menu-sub").textContent = "@" + me.username + " · " + (ROLE_TH[me.role] || me.role);
  // ซ่อนเมนูเป็นแค่ UX — สิทธิ์จริงตรวจที่ RLS / Edge Function
  document.querySelectorAll("[data-staff]").forEach((el) => (el.hidden = !isStaff()));
  for (const id of ["me-avatar", "composer-avatar"]) $(id).textContent = initial;
  $("greeting").textContent = greeting() + ", " + (me.first_name || me.username);
  refreshNotifDot();
  const page = new URLSearchParams(location.search).get("page");
  await goPage(["myprofile", "member", "settings", "people"].includes(page) ? page : "feed");
}
function greeting() { const hr = new Date().getHours(); return hr < 12 ? "สวัสดีตอนเช้า" : hr < 17 ? "สวัสดีตอนบ่าย" : "สวัสดีตอนเย็น"; }
// จุดแดงที่เมนูแจ้งเตือน เมื่อมีรายการที่ยังไม่ได้อ่าน
async function refreshNotifDot() {
  try { const rows = await api("notification?select=notification_id&is_read=eq.false&user_id=eq." + me.user_id + "&limit=1"); document.querySelectorAll(".js-notif-dot").forEach((d) => (d.hidden = !rows.length)); }
  catch (e) { /* ไม่แสดงจุดแดงก็ใช้งานต่อได้ */ }
}

/* ---------- สถานะโหลด / ผิดพลาด ---------- */
function skeletonCards(n = 3) {
  return Array.from({ length: n }, () => h("div", { class: "card", "aria-hidden": "true" },
    h("div", { class: "sk-head" }, h("div", { class: "skeleton" }), h("div", { style: "flex:1" }, h("div", { class: "skeleton sk-line w40" }), h("div", { class: "skeleton sk-line w60" }))),
    h("div", { class: "skeleton sk-line" }), h("div", { class: "skeleton sk-line w60" })));
}
function stateBox(iconName, title, text, action) {
  return h("div", { class: "empty-state" }, ico(iconName, 36), h("strong", {}, title), text ? h("span", {}, text) : null, action || null);
}
const LOAD_TARGET = { feed: "feed-list", notifications: "notifications-list", dashboard: "dash-grid", people: "people-list", member: "member-content" };
function showLoadError(name, err) {
  const box = LOAD_TARGET[name] && $(LOAD_TARGET[name]);
  if (box) box.replaceChildren(stateBox("refresh", "โหลดข้อมูลไม่สำเร็จ", err.message, h("button", { class: "small", type: "button", onclick: () => goPage(name) }, "ลองอีกครั้ง")));
}

async function goPage(name) {
  if (name === "chat" && !isStaff()) return;
  const url = new URL(location.href);
  if (name === "member" && url.searchParams.get("id") === String(me.user_id)) name = "myprofile";
  if (name !== "member" && url.searchParams.get("page") === "member") {
    if (name === "myprofile") url.searchParams.set("page", name);
    else url.searchParams.delete("page");
    url.searchParams.delete("id");
    history.replaceState(history.state, "", url);
  }
  showOnly("page-" + name);
  try {
    if (name === "feed") { loadRail(); loadFeedSidebar(); await loadFeed(); }
    if (name === "dashboard") await loadDashboard();
    if (name === "people") await loadPeople();
    if (name === "myprofile") await loadMyProfile();
    if (name === "member") await loadMemberProfile(url.searchParams.get("id"));
    if (name === "notifications") await loadNotifications();
    if (name === "settings") loadSettings();
  } catch (e) { toast(e.message, true); showLoadError(name, e); }
}

/* ---------- เข้าสู่ระบบ / สมัครสมาชิก / โปรไฟล์ ---------- */
function setAuthError(msg, field) {
  $("auth-error").hidden = !msg;
  $("auth-error-text").textContent = msg || "";
  for (const id of ["auth-first", "auth-last", "auth-email", "auth-password", "auth-confirm"]) $(id).removeAttribute("aria-invalid");
  if (msg && field) { $(field).setAttribute("aria-invalid", "true"); $(field).focus(); }
}
function setAuthMode(mode) {
  authMode = mode;
  const registering = mode === "register";
  $("seg-login").classList.toggle("active", !registering);
  $("seg-register").classList.toggle("active", registering);
  $("seg-login").setAttribute("aria-pressed", String(!registering));
  $("seg-register").setAttribute("aria-pressed", String(registering));
  $("register-fields").hidden = !registering;
  $("register-confirm").hidden = !registering;
  $("auth-submit").textContent = registering ? "สร้างบัญชี UniLink" : "เข้าสู่ระบบ";
  $("auth-title").textContent = registering ? "สมัครสมาชิก" : "เข้าสู่ระบบ";
  $("auth-description").textContent = registering ? "สร้างบัญชีเพื่อเริ่มต้นเชื่อมต่อกับเพื่อนในมหาวิทยาลัย" : "เชื่อมต่อเพื่อนและแบ่งปันเรื่องราวในมหาวิทยาลัย";
  $("auth-password").autocomplete = registering ? "new-password" : "current-password";
  $("auth-password").placeholder = registering ? "อย่างน้อย 6 ตัวอักษร" : "กรอกรหัสผ่าน";
  $("auth-password").value = "";
  $("auth-confirm").value = "";
  document.querySelectorAll(".pw-toggle").forEach((button) => setPasswordVisibility(button, false));
  setAuthError("");
}

function setPasswordVisibility(button, show) {
  $(button.dataset.for).type = show ? "text" : "password";
  const field = button.dataset.for === "auth-confirm" ? "รหัสผ่านยืนยัน" : "รหัสผ่าน";
  button.setAttribute("aria-pressed", String(show));
  button.setAttribute("aria-label", (show ? "ซ่อน" : "แสดง") + field);
  button.replaceChildren(ico(show ? "eyeoff" : "eye", 20));
}

async function afterSignedIn() {
  const rows = await api("users?select=user_id,username,first_name,last_name,bio,profile_picture,role,profile_private,student_status&auth_id=eq." + session.uid);
  if (!rows || rows.length === 0) {
    // ดึงชื่อ-นามสกุลที่กรอกตอนสมัครจาก Supabase Auth มาเติมในโปรไฟล์ครั้งแรก
    try {
      const authProfile = await authUserDetails();
      $("pf-first").value = authProfile.user_metadata?.first_name || "";
      $("pf-last").value = authProfile.user_metadata?.last_name || "";
    } catch (e) { /* ยังสามารถกรอกโปรไฟล์เองได้ */ }
    showProfileForm(); return;
  }
  me = rows[0];
  await enterApp();
}

// ตรวจข้อมูลฟอร์มฝั่งหน้าเว็บ (เงื่อนไขเดียวกับของเดิม: ต้องกรอกชื่อ-นามสกุลตอนสมัคร, รหัสผ่านตรงกัน, อย่างน้อย 6 ตัว)
function validateAuth(registering) {
  const email = $("auth-email").value.trim(), password = $("auth-password").value;
  if (!email || !$("auth-email").checkValidity()) return ["กรอกอีเมลให้ถูกต้อง", "auth-email"];
  if (registering) {
    if (!/^[^@\s]+@bumail\.net$/i.test(email)) return ["กรุณาใช้อีเมลมหาวิทยาลัย @bumail.net", "auth-email"];
    if (!$("auth-first").value.trim()) return ["กรุณากรอกชื่อ", "auth-first"];
    if (!$("auth-last").value.trim()) return ["กรุณากรอกนามสกุล", "auth-last"];
  }
  if (!password) return ["กรอกรหัสผ่าน", "auth-password"];
  if (registering && password.length < 6) return ["รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร", "auth-password"];
  if (registering && password !== $("auth-confirm").value) return ["รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน", "auth-confirm"];
  return null;
}

async function onAuthSubmit(ev) {
  ev.preventDefault();
  const registering = authMode === "register";
  const bad = validateAuth(registering);
  if (bad) { setAuthError(bad[0], bad[1]); return; }
  setAuthError("");
  const email = $("auth-email").value.trim();
  const password = $("auth-password").value;
  setBusy($("auth-submit"), true);
  try {
    if (registering) {
      const firstName = $("auth-first").value.trim();
      const lastName = $("auth-last").value.trim();
      // Supabase Auth เก็บชื่อ-นามสกุลใน user_metadata ก่อนสร้างโปรไฟล์ users
      // ไม่แก้ไข Schema และไม่บันทึกรหัสผ่านในตาราง users
      const d = await authCall("signup", { email, password, data: { first_name: firstName, last_name: lastName } });
      if (!d.access_token) { $("form-auth").reset(); setAuthMode("login"); toast("ส่งคำขอสมัครแล้ว หากระบบกำหนดให้ยืนยันอีเมล กรุณาตรวจกล่องจดหมายก่อนเข้าสู่ระบบ"); return; }
      session = { access_token: d.access_token, refresh_token: d.refresh_token, uid: d.user.id };
    } else {
      const d = await authCall("token?grant_type=password", { email, password });
      session = { access_token: d.access_token, refresh_token: d.refresh_token, uid: d.user.id };
    }
    saveSession();
    $("form-auth").reset();
    await afterSignedIn();
  } catch (e) { setAuthError(e.message); }
  finally { setBusy($("auth-submit"), false); }
}

async function onProfileSubmit(ev) {
  ev.preventDefault();
  setBusy($("pf-submit"), true);
  try {
    const u = await authUserEmail();
    const rows = await api("users", "POST", {
      auth_id: session.uid, email: u,
      username: $("pf-username").value.trim(),
      first_name: $("pf-first").value.trim(),
      last_name: $("pf-last").value.trim()
    });
    me = { ...rows[0], role: rows[0].role || "user" };
    await enterApp();
  } catch (e) { toast(/duplicate|unique|23505/i.test(e.message) ? "ชื่อผู้ใช้หรืออีเมลนี้ถูกใช้แล้ว" : e.message, true); }
  finally { setBusy($("pf-submit"), false); }
}
async function authUserDetails() {
  const res = await fetch(AUTH + "user", { headers: { apikey: CFG.SUPABASE_KEY, Authorization: "Bearer " + session.access_token } });
  if (!res.ok) throw new Error("อ่านข้อมูลบัญชีไม่ได้");
  return await res.json();
}
async function authUserEmail() { return (await authUserDetails()).email; }

async function logout() {
  try {
    if (session) await fetch(AUTH + "logout", { method: "POST", headers: { apikey: CFG.SUPABASE_KEY, Authorization: "Bearer " + session.access_token } });
  } catch (e) { /* ออกจากระบบฝั่งเครื่องต่อไป */ }
  clearSession(); me = null; showAuth();
}

/* ---------- ฟีด : CRUD โพสต์ + คอมเมนต์ + ถูกใจ ---------- */
async function loadFeedComments() {
  const view = "v_comment_detail?select=comment_id,post_id,commenter_id,commenter,comment_content,created_at";
  const order = "&order=created_at.asc,comment_id.asc";
  try {
    return { rows: await api(view + ",parent_comment_id" + order), canReply: true };
  } catch (error) {
    if (error.code !== "42703" || !error.message.includes("parent_comment_id")) throw error;
    return { rows: await api(view + order), canReply: false };
  }
}

async function loadFeed() {
  const userId = me.user_id;
  const list = $("feed-list");
  if (!list.children.length) list.replaceChildren(...skeletonCards());
  const [posts, likeCounts, comments, mine, authors, photos] = await Promise.all([
    api("v_post_detail?select=*&order=created_at.desc&limit=50"),          // อ่านจาก View
    api("v_post_like_count?select=post_id,total_likes"),                    // อ่านจาก View
    loadFeedComments(),
    api("post_like?select=post_id&user_id=eq." + me.user_id),
    api("users?select=user_id,first_name,last_name,username,profile_picture"),
    api("photo?select=post_id,photo_url,caption&post_id=not.is.null&order=created_at.asc")
  ]);
  if (me?.user_id !== userId || !session) return;
  myLikes = new Set(mine.map((r) => r.post_id));
  const likeMap = new Map(likeCounts.map((r) => [r.post_id, r.total_likes]));
  const authorMap = new Map(authors.map((u) => [u.user_id, u]));
  feedPeople = authors.filter((u) => u.user_id !== me.user_id);
  const photosByPost = new Map();
  for (const photo of photos) { if (!photosByPost.has(photo.post_id)) photosByPost.set(photo.post_id, []); photosByPost.get(photo.post_id).push(photo); }
  const byPost = new Map();
  for (const c of comments.rows) { if (!byPost.has(c.post_id)) byPost.set(c.post_id, []); byPost.get(c.post_id).push(c); }

  list.replaceChildren();
  if (posts.length === 0) list.append(stateBox("edit", "ยังไม่มีโพสต์", "เป็นคนแรกที่แบ่งปันเรื่องราวให้เพื่อน ๆ"));
  for (const p of posts) list.append(renderPost(p, likeMap.get(p.post_id) || 0, byPost.get(p.post_id) || [],
    authorMap.get(p.user_id), photosByPost.get(p.post_id) || [], authorMap, comments.canReply));
  justLikedId = null;
  filterLoadedPosts();
}

function safeImageUrl(value) {
  if (typeof value !== "string") return null;
  // รองรับรูปที่เก็บในโปรเจกต์เอง (เช่น assets/photos/photo_5.jpg) โดยอ้างอิงจากหน้าเว็บ
  try { const url = new URL(value, document.baseURI); return ["https:", "http:"].includes(url.protocol) ? url.href : null; } catch { return null; }
}
function avatarEl(user, name, cls = "") {
  const url = safeImageUrl(user?.profile_picture);
  return url ? h("img", { class: "avatar avatar-photo " + cls, src: url, alt: "รูปโปรไฟล์ของ " + name, loading: "lazy", referrerpolicy: "no-referrer" })
             : h("span", { class: "avatar " + cls, "aria-hidden": "true" }, initialOf(name));
}

function postIdentity(user, displayName, metadata, profileHref = null) {
  const label = h("span", {}, h("span", { class: "author" }, displayName), h("span", { class: "when" }, metadata));
  return h(profileHref ? "a" : "span", {
    class: "post-identity" + (profileHref ? " post-profile-link" : ""), href: profileHref
  }, avatarEl(user, displayName), label);
}

function commentThread(postId, comments, authorMap, canReply) {
  const commentsBox = h("div", { class: "comments", id: "comments-" + postId, hidden: !openComments.has(postId) });
  const input = h("input", { id: "c-" + postId, name: "c", placeholder: "เขียนความคิดเห็น...", required: true, maxlength: "500", autocomplete: "off" });
  const targetLabel = h("span", { role: "status" });
  const cancel = h("button", { class: "small ghost", type: "button", onclick: () => selectReply(null) }, "ยกเลิก");
  const replyTarget = h("div", { class: "comment-reply-target", hidden: true }, targetLabel, cancel);
  let parentId = null;

  function selectReply(comment) {
    parentId = comment?.comment_id ?? null;
    targetLabel.textContent = comment ? "ตอบกลับ @" + comment.commenter : "";
    replyTarget.hidden = !comment;
    input.placeholder = comment ? "เขียนคำตอบ..." : "เขียนความคิดเห็น...";
    input.focus();
  }

  const byId = new Map(comments.map((comment) => [comment.comment_id, comment]));
  const children = new Map();
  for (const comment of comments) {
    const parent = byId.has(comment.parent_comment_id) ? comment.parent_comment_id : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent).push(comment);
  }
  const stack = (children.get(null) || []).toReversed().map((comment) => ({ comment, depth: 0 }));
  while (stack.length) {
    const { comment, depth } = stack.pop();
    const target = byId.get(comment.parent_comment_id);
    commentsBox.append(h("div", { class: "comment" + (depth ? " comment-reply" : ""),
      style: "--reply-depth:" + Math.min(depth, 2) },
      avatarEl(authorMap?.get(comment.commenter_id), comment.commenter, "sm"),
      h("div", { class: "bubble-c" }, h("b", {}, comment.commenter),
        target ? h("span", { class: "comment-parent" }, "ตอบกลับ @" + target.commenter) : null,
        h("div", {}, comment.comment_content),
        h("div", { class: "comment-meta" },
          h("small", {}, fmt(comment.created_at)),
          canReply ? h("button", { class: "small ghost", type: "button", onclick: () => selectReply(comment) }, "ตอบกลับ") : null)),
      comment.commenter_id === me.user_id ? h("button", { class: "icon-btn", type: "button",
        "aria-label": "ลบความคิดเห็น", title: "ลบความคิดเห็น", onclick: () => deleteComment(comment.comment_id) }, ico("trash", 16)) : null));
    for (const reply of (children.get(comment.comment_id) || []).toReversed()) stack.push({ comment: reply, depth: depth + 1 });
  }
  if (!comments.length) commentsBox.append(h("p", { class: "empty" }, "ยังไม่มีความคิดเห็น"));
  commentsBox.append(replyTarget, h("form", { class: "comment-form", onsubmit: (ev) => addComment(ev, postId, parentId) },
    h("label", { class: "sr-only", for: "c-" + postId }, "เขียนความคิดเห็น"),
    input, h("button", { class: "small primary", type: "submit" }, ico("send", 16), "ส่ง")));
  return commentsBox;
}

function renderPost(p, likes, comments, authorRecord, postPhotos, authorMap, canReply) {
  const displayName = fullName(authorRecord) !== "ผู้ใช้งาน" ? fullName(authorRecord) : (p.author || "ผู้ใช้งาน");
  const username = authorRecord?.username || p.author;
  const mineP = p.user_id === me.user_id;
  const liked = myLikes.has(p.post_id);
  const open = openComments.has(p.post_id);
  const body = editingPostId === p.post_id
    ? h("div", {},
        h("label", { class: "sr-only", for: "edit-" + p.post_id }, "แก้ไขโพสต์"),
        h("textarea", { id: "edit-" + p.post_id, rows: "3" }, p.content),
        h("div", { class: "row end" },
          h("button", { class: "small", type: "button", onclick: () => { editingPostId = null; loadFeed(); } }, "ยกเลิก"),
          h("button", { class: "primary small", type: "button", onclick: () => savePostEdit(p.post_id) }, "บันทึก")))
    : h("div", { class: "post-body" }, p.content);

  // เมนูตัวเลือกเพิ่มเติม: แสดงเฉพาะเจ้าของโพสต์ (ตรงกับสิทธิ์แก้ไข/ลบเดิม)
  const menu = mineP
    ? h("div", { class: "menu-pop post-menu", hidden: true, role: "menu" },
        h("button", { type: "button", role: "menuitem", onclick: () => { editingPostId = p.post_id; loadFeed(); } }, ico("edit", 18), "แก้ไขโพสต์"),
        h("button", { type: "button", role: "menuitem", class: "danger", onclick: () => deletePost(p.post_id) }, ico("trash", 18), "ลบโพสต์"))
    : h("div", { class: "menu-pop post-menu", hidden: true, role: "menu" },
        h("div", { class: "who-line" }, h("strong", {}, "รายงานโพสต์นี้"), h("span", {}, "เลือกเหตุผล")),
        REPORT_REASONS.map((reason) => h("button", { type: "button", role: "menuitem", onclick: () => reportPost(p.post_id, reason) }, ico("flag", 18), reason)));
  const moreBtn = h("button", { class: "icon-btn", type: "button", "aria-label": "ตัวเลือกเพิ่มเติมของโพสต์", "aria-haspopup": "true", "aria-expanded": "false",
    onclick: (ev) => { ev.stopPropagation(); const willOpen = menu.hidden; closePostMenus(); menu.hidden = !willOpen; moreBtn.setAttribute("aria-expanded", String(willOpen)); } }, ico("more", 20));

  const commentsBox = commentThread(p.post_id, comments, authorMap, canReply);
  const profileHref = mineP ? "index.html?page=myprofile" : "index.html?page=member&id=" + encodeURIComponent(p.user_id);

  return h("article", { class: "card feed-post", "data-search": (String(p.author || "") + " " + String(p.content || "")).toLocaleLowerCase() },
    h("div", { class: "post-head" },
      postIdentity(authorRecord, displayName, "@" + username + " · " + fmt(p.created_at), profileHref),
      editingPostId !== p.post_id ? h("div", { class: "menu-wrap" }, moreBtn, menu) : null),
    body,
    postPhotos.length ? h("div", { class: "post-gallery" + (postPhotos.length > 1 ? " multiple" : "") }, postPhotos.slice(0, 4).map((photo) => { const url = safeImageUrl(photo.photo_url); return url ? h("img", { src: url, alt: photo.caption || "รูปภาพประกอบโพสต์", loading: "lazy", referrerpolicy: "no-referrer" }) : null; })) : null,
    h("div", { class: "post-social-count" }, h("span", {}, ico("heart", 16), likes + " คนถูกใจ"), h("span", {}, ico("comment", 16), comments.length + " ความคิดเห็น")),
    h("div", { class: "actions" },
      h("button", { type: "button", class: (liked ? "liked " : "") + (justLikedId === p.post_id ? "pop" : ""), "aria-pressed": String(liked), onclick: () => toggleLike(p.post_id, liked) }, ico("heart", 20), liked ? "ถูกใจแล้ว" : "ถูกใจ"),
      h("button", { type: "button", "aria-expanded": String(open), "aria-controls": "comments-" + p.post_id,
        onclick: (ev) => { const nowOpen = commentsBox.hidden; commentsBox.hidden = !nowOpen; ev.currentTarget.setAttribute("aria-expanded", String(nowOpen)); if (nowOpen) openComments.add(p.post_id); else openComments.delete(p.post_id); if (nowOpen) commentsBox.querySelector("input")?.focus(); } },
        ico("comment", 20), "ความคิดเห็น")),
    commentsBox);
}
function closePostMenus() { document.querySelectorAll(".post-menu").forEach((m) => { m.hidden = true; const b = m.parentElement?.querySelector("button[aria-expanded]"); if (b) b.setAttribute("aria-expanded", "false"); }); }

async function createPost(ev) {
  ev.preventDefault();
  const content = $("post-content").value.trim();
  if (!content) return;
  setBusy($("post-submit"), true);
  try {
    await api("post", "POST", { user_id: me.user_id, content });
    $("post-content").value = "";
    updatePostCount();
    toast("โพสต์แล้ว");
    if (!$("page-myprofile").hidden) await loadMyProfile();
    else if (!$("page-feed").hidden) await loadFeed();
  }
  catch (e) { toast(e.message, true); }
  finally { setBusy($("post-submit"), false); }
}
function updatePostCount() { $("post-count").textContent = $("post-content").value.length.toLocaleString("th-TH") + " ตัวอักษร"; }
async function savePostEdit(postId) {
  const content = $("edit-" + postId).value.trim();
  if (!content) { toast("เนื้อหาโพสต์ต้องไม่ว่าง", true); return; }
  try { await api("post?post_id=eq." + postId, "PATCH", { content, updated_at: new Date().toISOString() }); editingPostId = null; toast("แก้ไขแล้ว"); await loadFeed(); }
  catch (e) { toast(e.message, true); }
}
// เหตุผลรายงานชุดเดียวกับข้อมูลในตาราง report
const REPORT_REASONS = ["สแปม", "ข้อมูลเท็จ", "โฆษณาเกินจริง", "ล่วงละเมิดผู้อื่น", "ข้อความไม่เหมาะสม"];
async function reportPost(postId, reason) {
  closePostMenus();
  try {
    // status/created_at ใช้ค่าเริ่มต้นของฐานข้อมูล (pending); RLS บังคับ reported_by = ผู้ใช้ที่ล็อกอิน
    await api("report", "POST", { reported_by: me.user_id, post_id: postId, reason });
    toast("ส่งรายงานแล้ว ขอบคุณที่แจ้ง");
  } catch (e) { toast(e.message, true); }
}
async function deletePost(postId) {
  closePostMenus();
  if (!confirm("ลบโพสต์นี้?")) return;
  try { await api("post?post_id=eq." + postId, "DELETE"); toast("ลบโพสต์แล้ว"); await loadFeed(); }
  catch (e) { toast(e.message, true); }
}
async function addComment(ev, postId, parentId) {
  ev.preventDefault();
  const form = ev.currentTarget;
  const input = form.elements.c;
  const button = form.querySelector("[type=submit]");
  const content = input.value.trim();
  if (!content || button.disabled) return;
  const payload = { post_id: postId, user_id: me.user_id, content };
  if (parentId !== null) payload.parent_comment_id = parentId;
  setBusy(button, true);
  try {
    await api("comment", "POST", payload);
    input.value = "";
    openComments.add(postId);
    await loadFeed();
  }
  catch (e) { toast(e.message, true); }
  finally { setBusy(button, false); }
}
async function deleteComment(commentId) {
  try { await api("comment?comment_id=eq." + commentId, "DELETE"); await loadFeed(); }
  catch (e) { toast(e.message, true); }
}
async function toggleLike(postId, liked) {
  try {
    if (liked) await api("post_like?user_id=eq." + me.user_id + "&post_id=eq." + postId, "DELETE");
    else { await api("post_like", "POST", { user_id: me.user_id, post_id: postId }); justLikedId = postId; }
    await loadFeed();
  } catch (e) { toast(e.message, true); }
}

/* ---------- Analytics : แสดงผลจาก View ---------- */
const formatCount = new Intl.NumberFormat("th-TH").format;
const formatShare = new Intl.NumberFormat("th-TH", { style: "percent", maximumFractionDigits: 1 }).format;
const sumOf = (rows, key) => rows.reduce((a, r) => a + Number(r[key] || 0), 0);
const reportStatuses = {
  pending: ["รอตรวจ", "rose"], reviewing: ["กำลังตรวจ", "blue"],
  resolved: ["ดำเนินการแล้ว", "violet"], dismissed: ["ยกเลิกรายงาน", "slate"]
};
const messageTypes = {
  text: ["ข้อความ", "rose"], image: ["รูปภาพ", "blue"], file: ["ไฟล์", "violet"]
};

function analyticsCard(title, note, chart, wide = false) {
  return h("section", { class: "card analytics-card" + (wide ? " wide" : "") },
    h("h3", {}, title), note ? h("p", { class: "chart-note" }, note) : null,
    chart || h("p", { class: "analytics-empty" }, "ยังไม่มีข้อมูล"));
}

function horizontalChart(rows, labelKey, valueKey, dot = false) {
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map((r) => Number(r[valueKey])));
  return h("ul", { class: "chart-ranks" + (dot ? " chart-dots" : "") },
    rows.map((row) => h("li", {},
      h("div", { class: "chart-row" }, h("span", {}, row[labelKey] || "ไม่ระบุ"), h("b", {}, formatCount(row[valueKey]))),
      h("div", { class: "chart-track", "aria-hidden": "true" },
        h("div", { class: "chart-fill", style: "--size:" + (Number(row[valueKey]) / max * 100) + "%" })))));
}

function reportDonut(rows) {
  const total = sumOf(rows, "total_reports");
  if (!total) return null;
  let cumulative = 0;
  const stops = [];
  const legend = rows.filter((r) => Number(r.total_reports) > 0).map((row) => {
    const [label, color] = reportStatuses[row.status] || [row.status, "slate"];
    const count = Number(row.total_reports);
    const start = cumulative / total;
    cumulative += count;
    stops.push(`var(--series-${color}) ${start * 100}% ${cumulative / total * 100}%`);
    return h("li", { class: "chart-row" },
      h("span", { class: "chart-key" }, h("span", { class: "chart-swatch", "data-series": color, "aria-hidden": "true" }), label),
      h("span", { class: "chart-legend-value" }, h("b", {}, formatCount(count)), h("small", {}, formatShare(count / total))));
  });
  return h("div", { class: "chart-donut" },
    h("div", { class: "donut-ring", style: "--ring:conic-gradient(" + stops.join(",") + ")" },
      h("div", { class: "donut-total" }, h("b", {}, formatCount(total)), h("span", {}, "รายงานทั้งหมด"))),
    h("ul", { class: "donut-legend" }, legend));
}

function likedColumns(rows) {
  if (!rows.length) return null;
  const max = Math.max(1, ...rows.map((r) => Number(r.total_likes)));
  return h("div", { class: "chart-liked" },
    h("ul", { class: "chart-columns", style: "--columns:" + rows.length },
      rows.map((row) => h("li", { class: "chart-column" },
        h("div", { class: "column-well", style: "--size:" + (Number(row.total_likes) / max * 100) + "%" },
          h("div", { class: "column-fill", "aria-hidden": "true" }),
          h("b", {}, formatCount(row.total_likes))),
        h("span", {}, "#" + row.post_id)))),
    h("ul", { class: "chart-posts" },
      rows.map((row) => h("li", {}, h("span", {}, "#" + row.post_id), h("span", {}, row.author || "ผู้ใช้งาน")))));
}

function messageStacks(rows) {
  if (!rows.length) return null;
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.conversation_type)) groups.set(row.conversation_type, []);
    const [label, color] = messageTypes[row.message_type] || [row.message_type, "slate"];
    groups.get(row.conversation_type).push({ label, color, count: Number(row.total_messages) });
  }
  const conversations = [...groups].map(([type, parts]) => ({
    label: ({ private: "แชทส่วนตัว", group: "แชทกลุ่ม" })[type] || type,
    parts: parts.sort((a, b) => a.color.localeCompare(b.color)),
    total: sumOf(parts, "count")
  }));
  const max = Math.max(1, ...conversations.map((chat) => chat.total));
  return h("ul", { class: "chart-stacks" },
    conversations.map((chat) => h("li", {},
      h("div", { class: "chart-row" }, h("span", {}, chat.label), h("b", {}, formatCount(chat.total))),
      h("div", { class: "chart-track", "aria-hidden": "true" },
        chat.parts.map((part) => h("div", { class: "stack-part", "data-series": part.color,
          style: "--size:" + (part.count / max * 100) + "%" }))),
      h("ul", { class: "stack-legend" }, chat.parts.map((part) => h("li", { class: "chart-key" },
        h("span", { class: "chart-swatch", "data-series": part.color, "aria-hidden": "true" }),
        h("span", {}, part.label), h("b", {}, formatCount(part.count))))))));
}
function tableCard(title, cols, rows, note) {
  return h("div", { class: "card wide" },
    h("h3", {}, title),
    note ? h("div", { class: "chart-note" }, note) : null,
    rows.length === 0 ? h("div", { class: "empty" }, "ไม่มีข้อมูล") :
      h("div", { class: "scroll" }, h("table", {},
        h("thead", {}, h("tr", {}, cols.map(([, t]) => h("th", {}, t)))),
        h("tbody", {}, rows.map((r) => h("tr", {}, cols.map(([k]) => h("td", {}, k === "created_at" ? fmt(r[k]) : r[k]))))))));
}
function kpiTile(iconName, value, label) {
  return h("div", { class: "kpi" }, h("span", { class: "notif-ico" }, ico(iconName, 20)), h("div", {}, h("b", {}, Number(value).toLocaleString("th-TH")), h("span", {}, label)));
}

async function loadDashboard() {
  const staff = isStaff();
  $("dash-note").textContent = staff
    ? "คุณเป็น " + me.role + ": สถิติรายงานแสดงข้อมูลทั้งระบบ ส่วนสถิติแชทแสดงเฉพาะห้องที่คุณเป็นสมาชิก"
    : "สถิติรายงานและแชทแสดงเฉพาะข้อมูลของคุณเอง (ตามสิทธิ์ของระบบ)";
  if (!$("dash-grid").children.length) { $("dash-kpis").replaceChildren(); $("dash-grid").replaceChildren(...skeletonCards(2)); }
  const [rStatus, topAuthors, topLiked, msgTypes, attach, rReason, pending] = await Promise.all([
    api("v_report_status?select=*&order=total_reports.desc"),
    api("v_user_post_count?select=*&order=total_posts.desc&limit=10"),
    api("v_post_like_count?select=post_id,author,total_likes&order=total_likes.desc&limit=5"),
    api("v_message_type_stats?select=*"),
    api("v_attachment_stats?select=*&order=total_files.desc"),
    staff ? api("v_report_reason?select=*&order=total_reports.desc") : Promise.resolve([]),
    staff ? api("v_pending_post_reports?select=*&order=created_at.asc") : Promise.resolve([])
  ]);
  const pendingRow = rStatus.find((r) => r.status === "pending");
  $("dash-kpis").replaceChildren(
    kpiTile("flag", sumOf(rStatus, "total_reports"), staff ? "รายงานทั้งหมด" : "รายงานของฉัน"),
    kpiTile("clock", pendingRow ? pendingRow.total_reports : 0, "รายงานรอตรวจ"),
    kpiTile("message", sumOf(msgTypes, "total_messages"), "ข้อความในแชทของฉัน"),
    kpiTile("file", sumOf(attach, "total_files"), "ไฟล์แนบในแชทของฉัน"));
  const g = $("dash-grid");
  g.replaceChildren(
    analyticsCard("สถานะรายงาน", staff ? "สัดส่วนรายงานทั้งระบบ" : "สัดส่วนรายงานที่ฉันส่ง", reportDonut(rStatus)),
    analyticsCard("โพสต์ที่ได้รับถูกใจมากที่สุด", "จำนวนถูกใจของ 5 โพสต์อันดับแรก", likedColumns(topLiked)),
    analyticsCard("ข้อความในแชทของฉัน", "เปรียบเทียบจำนวนข้อความในแชทส่วนตัวและแชทกลุ่ม", messageStacks(msgTypes), true),
    analyticsCard("ผู้ใช้ที่โพสต์มากที่สุด", "จำนวนโพสต์ของ 10 บัญชีอันดับแรก", horizontalChart(topAuthors, "username", "total_posts")),
    analyticsCard("ไฟล์แนบในแชทของฉัน", "จำนวนไฟล์แยกตามชนิด", horizontalChart(attach, "file_type", "total_files", true)));
  if (staff) {
    g.append(
      analyticsCard("เหตุผลของรายงาน", "รายงานทั้งระบบสำหรับผู้ดูแล", horizontalChart(rReason, "reason", "total_reports"), true),
      tableCard("รายงานโพสต์ที่รอตรวจสอบ",
        [["report_id", "#"], ["reported_by", "ผู้รายงาน"], ["post_owner", "เจ้าของโพสต์"], ["post_content", "เนื้อหาโพสต์"], ["reason", "เหตุผล"], ["created_at", "เวลา"]],
        pending, pending.length + " รายการ"));
  }
}

/* ---------- AI Assistant (เรียก Edge Function "chat") ---------- */
// [นอกสไลด์] Supabase Edge Function: POST {SUPABASE_URL}/functions/v1/chat พร้อม JWT ของผู้ใช้
const CHAT_EXAMPLES = [
  "ผู้ใช้คนไหนโพสต์มากที่สุด 5 อันดับแรก",
  "รายงานแต่ละสถานะมีกี่รายการ",
  "เหตุผลการรายงานแบบไหนพบบ่อยที่สุด",
  "ไฟล์แนบแต่ละชนิดมีขนาดเฉลี่ยและส่วนเบี่ยงเบนมาตรฐานเท่าไร",
  "ข้อความในกลุ่มกับแชทส่วนตัว แยกตามประเภทข้อความ มีกี่ข้อความ"
];

async function callChat(question, retry = true) {
  const res = await fetch(CFG.SUPABASE_URL + "/functions/v1/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: CFG.SUPABASE_KEY, Authorization: "Bearer " + session.access_token },
    body: JSON.stringify({ question })
  });
  if (res.status === 401 && retry && (await refreshToken())) return callChat(question, false);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "เรียก Chat ไม่สำเร็จ (" + res.status + ")");
  return data;
}

function chatResultTable(rows) {
  if (!rows || rows.length === 0) return h("div", { class: "empty" }, "ไม่มีข้อมูล");
  const cols = Object.keys(rows[0]);
  return h("div", { class: "scroll" }, h("table", {},
    h("thead", {}, h("tr", {}, cols.map((c) => h("th", {}, c)))),
    h("tbody", {}, rows.map((r) => h("tr", {}, cols.map((c) => h("td", {}, r[c] === null ? "" : r[c])))))));
}

function addChatBubble(node) {
  $("chat-empty").hidden = true;
  $("chat-log").append(node);
  node.scrollIntoView({ behavior: "smooth", block: "end" });
}

async function onChatSubmit(e) {
  e.preventDefault();
  const q = $("chat-input").value.trim();
  if (!q || !isStaff()) return;
  addChatBubble(h("div", { class: "bubble user" }, q));
  $("chat-input").value = "";
  $("chat-send").disabled = true;
  const wait = h("div", { class: "bubble bot muted", role: "status", "aria-label": "กำลังประมวลผล" }, h("span", { class: "typing" }, h("i"), h("i"), h("i")));
  addChatBubble(wait);
  try {
    const d = await callChat(q);
    wait.className = "bubble bot";
    wait.removeAttribute("aria-label");
    // replaceChildren(null) ของเบราว์เซอร์จะใส่ข้อความ "null" ลงหน้าเว็บ จึงต้องกรองค่าว่างออกก่อน
    wait.replaceChildren(...[
      d.type ? h("span", { class: "badge" }, d.type) : null,
      h("p", {}, d.answer),
      d.sql ? h("details", {}, h("summary", {}, "SQL ที่ใช้ (หลักฐาน)"), h("pre", {}, d.sql)) : null,
      d.sql ? h("details", {}, h("summary", {}, "ตารางผลลัพธ์ดิบ (" + d.rows.length + " แถว)"), chatResultTable(d.rows)) : null
    ].filter(Boolean));
  } catch (err) {
    wait.className = "bubble bot err";
    wait.replaceChildren(ico("x", 16), " " + err.message);
  } finally {
    $("chat-send").disabled = false;
  }
}

function initChat() {
  $("form-chat").addEventListener("submit", onChatSubmit);
  $("chat-chips").replaceChildren(...CHAT_EXAMPLES.map((q) =>
    h("button", { type: "button", class: "chip", onclick: () => { $("chat-input").value = q; $("chat-input").focus(); } }, q)));
}

let feedPeople = [];
let searchMode = "people";
function filterLoadedPosts() {
  const q = $("feed-search").value.trim().toLocaleLowerCase();
  const posts = [...$("feed-list").querySelectorAll(".feed-post")];
  const matches = posts.filter((post) => post.dataset.search.includes(q));
  for (const post of posts) post.hidden = !!q && !matches.includes(post);
  $("feed-search-results").hidden = !q;
  $("feed-list").hidden = !!q && (searchMode === "people" || !matches.length);
  if ($("form-post").parentElement === $("feed-composer-slot")) $("form-post").hidden = !!q;
  $("page-feed").querySelector(".welcome").hidden = !!q;
  $("feed-search-people").setAttribute("aria-pressed", String(searchMode === "people"));
  $("feed-search-posts").setAttribute("aria-pressed", String(searchMode === "posts"));
  const peopleList = $("feed-people-matches");
  peopleList.replaceChildren();
  if (!q) return;
  const status = $("feed-search-status");
  if (searchMode === "posts") {
    status.textContent = matches.length ? `พบ ${matches.length} โพสต์ในฟีดล่าสุด` : "ไม่พบโพสต์ในฟีดล่าสุด";
    return;
  }
  const people = feedPeople.filter((person) => [fullName(person), person.username].join(" ").toLocaleLowerCase().includes(q));
  status.textContent = people.length ? `พบ ${people.length} คน` : "ไม่พบผู้ใช้";
  for (const person of people.slice(0, 12)) peopleList.append(personCard(person, h("button", {
    class: "small", type: "button", onclick: async () => {
      $("people-search").value = person.username;
      showOnly("page-people");
      try { await loadPeople(person.user_id); }
      catch (error) { showLoadError("people", error); }
      $("people-search").focus();
    }
  }, "ไปหน้าเพื่อน")));
}

/* ---------- แชทล่าสุดบนฟีด ---------- */
const messages = window.MessageData;
let quickChat = null;
let sidebarRequest = 0;

async function loadFeedSidebar() {
  const userId = me.user_id;
  const request = ++sidebarRequest;
  const isCurrent = () => request === sidebarRequest && me?.user_id === userId && !$("page-feed").hidden;
  const [overview, notices] = await Promise.allSettled([
    messages.overview(api, userId),
    api("notification?select=type,message,is_read&user_id=eq." + userId + "&order=created_at.desc&limit=3")
  ]);
  if (!isCurrent()) return;

  const chatList = $("rail-chats");
  const activeChatId = chatList.contains(document.activeElement) ? document.activeElement.dataset.quickChat : null;
  chatList.replaceChildren();
  if (overview.status === "fulfilled") {
    const { chats, groups, reads, users } = overview.value;
    const unread = chats.some((chat) => !messages.prefs(userId, chat.conversation_id).mute
      && messages.unread(groups.get(chat.conversation_id), reads, userId).length);
    document.querySelectorAll(".js-chat-dot").forEach((dot) => { dot.hidden = !unread; });
    for (const chat of chats.slice(0, 4)) {
      const rows = groups.get(chat.conversation_id);
      const title = messages.title(chat, groups, users, userId);
      const count = messages.unread(rows, reads, userId).length;
      const button = h("button", { class: "conv-item", type: "button", "aria-haspopup": "dialog",
        "data-quick-chat": chat.conversation_id,
        onclick: () => openQuickChat(chat, title, reads, button) },
        h("span", { class: "avatar sm", "aria-hidden": "true" }, initialOf(title)),
        h("span", { class: "info" }, h("span", { class: "name" }, title), h("span", { class: "last" }, messages.preview(rows?.[0]))),
        count ? h("span", { class: "unread" }, count > 99 ? "99+" : count) : null);
      chatList.append(button);
      if (quickChat?.id === chat.conversation_id) quickChat.opener = button;
      if (activeChatId === String(chat.conversation_id)) button.focus({ preventScroll: true });
    }
    if (!chats.length) chatList.append(h("p", { class: "empty" }, "ยังไม่มีแชท"));
  } else {
    chatList.append(h("button", { class: "small", type: "button", onclick: loadFeedSidebar }, "ลองโหลดแชทอีกครั้ง"));
  }

  const noticeList = $("rail-notifications");
  noticeList.replaceChildren();
  if (notices.status === "fulfilled") {
    for (const notice of notices.value) noticeList.append(h("button", {
      class: "side-link rail-notice" + (notice.is_read ? "" : " is-unread"), type: "button", onclick: () => goPage("notifications")
    }, ico(NOTIF_ICON[notice.type] || "bell", 16), h("span", {}, notice.message),
    notice.is_read ? null : h("span", { class: "sr-only" }, "ยังไม่ได้อ่าน")));
    if (!notices.value.length) noticeList.append(h("p", { class: "empty" }, "ยังไม่มีการแจ้งเตือน"));
  } else {
    noticeList.append(h("p", { class: "empty" }, "โหลดการแจ้งเตือนไม่สำเร็จ"));
  }
}

function closeQuickChat(restoreFocus = true) {
  const opener = quickChat?.opener;
  if (quickChat) clearInterval(quickChat.timer);
  quickChat = null;
  $("feed-chat").hidden = true;
  if (restoreFocus) {
    if (opener?.isConnected) opener.focus();
    else $("rail-chats").querySelector("button")?.focus();
  }
}

function openQuickChat(chat, title, reads, opener) {
  closeQuickChat(false);
  const state = { id: chat.conversation_id, userId: me.user_id, isGroup: chat.conversation_type === "group", reads, opener };
  quickChat = state;
  $("quick-chat-title").textContent = title;
  $("quick-chat-avatar").textContent = initialOf(title);
  $("quick-chat-input").value = "";
  $("quick-chat-form").querySelector("button").disabled = false;
  $("quick-chat-body").replaceChildren(h("p", { class: "thread-empty" }, "กำลังโหลดข้อความ…"));
  $("feed-chat").hidden = false;
  $("quick-chat-close").focus();
  loadQuickThread(state, true);
  state.timer = setInterval(() => { if (!document.hidden) loadQuickThread(state); }, 5000);
}

async function loadQuickThread(state, scroll = false) {
  if (state.loading && !scroll) return;
  const request = Symbol();
  state.loading = request;
  const body = $("quick-chat-body");
  try {
    const rows = await api("message?select=message_id,sender_id,content,message_type,sent_at,edited_at,deleted_at&conversation_id=eq."
      + state.id + "&order=sent_at.desc,message_id.desc&limit=50");
    if (quickChat !== state || state.loading !== request || me?.user_id !== state.userId) return;
    const snapshot = JSON.stringify(rows);
    if (state.snapshot !== snapshot) {
      const bottom = scroll || body.scrollHeight - body.scrollTop - body.clientHeight < 60;
      const nodes = [];
      for (const row of [...rows].reverse()) {
        const mine = row.sender_id === state.userId;
        const sender = state.isGroup && !mine ? fullName(feedPeople.find((user) => user.user_id === row.sender_id)) : "";
        if (sender) nodes.push(h("div", { class: "msender" }, sender));
        nodes.push(h("div", { class: "mbubble" + (mine ? " mine" : "") }, messages.preview(row)),
          h("div", { class: "mmeta" + (mine ? " mine" : "") }, fmt(row.sent_at) + (row.edited_at && !row.deleted_at ? " · แก้ไขแล้ว" : "")));
      }
      body.replaceChildren(...(nodes.length ? nodes : [h("p", { class: "thread-empty" }, "ยังไม่มีข้อความ")]));
      if (bottom) body.scrollTop = body.scrollHeight;
      state.snapshot = snapshot;
    }
    const unread = messages.unread(rows, state.reads, state.userId);
    if (unread.length && !document.hidden) {
      try {
        await messages.markRead(api, unread, state.userId);
        unread.forEach((row) => state.reads.add(row.message_id));
        if (quickChat === state) {
          state.opener.querySelector(".unread")?.remove();
          loadFeedSidebar();
        }
      } catch { /* ลองอัปเดตสถานะอ่านใหม่ในรอบถัดไป */ }
    }
  } catch (error) {
    if (quickChat === state && state.loading === request && !state.snapshot) body.replaceChildren(h("p", { class: "thread-empty" }, error.message));
  } finally {
    if (state.loading === request) state.loading = null;
  }
}

async function sendQuickMessage(event) {
  event.preventDefault();
  const state = quickChat;
  const input = $("quick-chat-input");
  const content = input.value.trim();
  if (!state || state.sending || !content) return;
  state.sending = true;
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  const original = input.value;
  try {
    await api("message", "POST", { conversation_id: state.id, sender_id: state.userId, content, message_type: "text" });
    if (quickChat === state) {
      if (input.value === original) input.value = "";
      await loadQuickThread(state, true);
    }
    if (!$("page-feed").hidden) loadFeedSidebar();
  } catch (error) {
    toast(error.message, true);
  } finally {
    state.sending = false;
    if (quickChat === state) button.disabled = false;
  }
}


/* ---------- เพื่อน / แจ้งเตือน / โปรไฟล์ / ตั้งค่า ---------- */
let allPeople = [];
let friendships = [];
function personCard(person, action = null) {
  return h("div", { class: "card person-card" },
    avatarEl(person, fullName(person)),
    h("div", { class: "person-info" }, h("strong", {}, fullName(person)), h("div", { class: "muted" }, "@" + person.username)), action);
}
async function loadPeople(personId) {
  if (!$("people-list").children.length) $("people-list").replaceChildren(...skeletonCards(2));
  const [people, links, selected, selectedLinks] = await Promise.all([
    api("users?select=user_id,username,first_name,last_name,profile_picture&order=username.asc&limit=100"),
    api("friendship?select=friendship_id,user_id,friend_id,status"),
    personId ? api("users?select=user_id,username,first_name,last_name,profile_picture&user_id=eq." + personId) : [],
    personId ? getFriendshipPair(personId) : []
  ]);
  for (const person of selected) if (!people.some((p) => p.user_id === person.user_id)) people.unshift(person);
  for (const link of selectedLinks) {
    const index = links.findIndex((row) => row.friendship_id === link.friendship_id);
    if (index === -1) links.push(link);
    else links[index] = link;
  }
  allPeople = people.filter(p => p.user_id !== me.user_id);
  friendships = links;
  filterPeople();
  const incoming = links.filter(f => f.friend_id === me.user_id && f.status === "pending");
  const requestList = $("requests-list"); requestList.replaceChildren();
  if (!incoming.length) requestList.append(h("p", { class: "empty" }, "ไม่มีคำขอใหม่"));
  for (const f of incoming) {
    const p = people.find(p => p.user_id === f.user_id);
    if (p) requestList.append(personCard(p, h("div", { class: "person-actions" },
      h("button", { class: "primary small", type: "button", onclick: () => changeFriendship(f.friendship_id, "accepted") }, ico("check", 16), "ยอมรับ"),
      h("button", { class: "small", type: "button", onclick: () => changeFriendship(f.friendship_id, "rejected") }, "ปฏิเสธ"))));
  }
  const outgoing = links.filter((f) => f.user_id === me.user_id && f.status === "pending");
  const sentList = $("sent-requests-list");
  sentList.replaceChildren();
  if (!outgoing.length) sentList.append(h("p", { class: "empty" }, "ไม่มีคำขอที่รอตอบรับ"));
  for (const request of outgoing) {
    const person = people.find((u) => u.user_id === request.friend_id) || { username: "ผู้ใช้-" + request.friend_id };
    sentList.append(personCard(person, cancelRequestButton(request)));
  }
  const friends = links.filter(f => f.status === "accepted");
  const friendList = $("friends-list"); friendList.replaceChildren();
  if (!friends.length) friendList.append(h("p", { class: "empty" }, "ยังไม่มีเพื่อน ลองค้นหาเพื่อนในมหาวิทยาลัยด้านบน"));
  for (const f of friends) {
    const id = f.user_id === me.user_id ? f.friend_id : f.user_id;
    const p = people.find(p => p.user_id === id);
    if (p) friendList.append(personCard(p, unfriendButton(p)));
  }
}
function filterPeople() {
  const q = $("people-search").value.trim().toLocaleLowerCase();
  const list = $("people-list"); list.replaceChildren();
  const matches = allPeople.filter(p => (p.username + " " + p.first_name + " " + p.last_name).toLocaleLowerCase().includes(q)).slice(0, 30);
  if (!matches.length) list.append(h("p", { class: "empty" }, "ไม่พบผู้ใช้"));
  for (const p of matches) {
    const links = friendships.filter(f => (f.user_id === me.user_id && f.friend_id === p.user_id) || (f.friend_id === me.user_id && f.user_id === p.user_id));
    const f = links.find(f => f.status === "accepted") || links[0];
    let action;
    if (!f) action = h("button", { class: "primary small", type: "button",
      onclick: (event) => sendFriendRequest(p.user_id, event.currentTarget) }, ico("userplus", 16), "เพิ่มเพื่อน");
    // ตาราง friendship มี UNIQUE(user_id, friend_id) จึงส่งคำขอซ้ำหลังถูกปฏิเสธไม่ได้ — แสดงสถานะแทนปุ่ม
    else if (f.status === "pending" && f.friend_id === me.user_id) action = h("div", { class: "person-actions" },
      h("button", { class: "primary small", type: "button", onclick: () => changeFriendship(f.friendship_id, "accepted") }, "ยอมรับ"),
      h("button", { class: "small", type: "button", onclick: () => changeFriendship(f.friendship_id, "rejected") }, "ปฏิเสธ"));
    else if (f.status === "pending") action = cancelRequestButton(f);
    else if (f.status === "accepted") action = unfriendButton(p);
    else action = h("span", { class: "badge" },
      f.status === "blocked" ? "ไม่พร้อมใช้งาน" : f.status === "rejected" ? "คำขอถูกปฏิเสธ" : "ส่งคำขอแล้ว");
    list.append(personCard(p, action));
  }
}
const sendingFriendRequests = new Set();
async function sendFriendRequest(friendId, button) {
  if (sendingFriendRequests.has(friendId)) return;
  sendingFriendRequests.add(friendId);
  setBusy(button, true);
  try {
    let existing = await getFriendshipPair(friendId);
    if (!existing.length) {
      try {
        await api("friendship", "POST", { user_id: me.user_id, friend_id: friendId, status: "pending" });
      } catch (error) {
        if (error.code !== "23505") throw error;
        existing = await getFriendshipPair(friendId);
        if (!existing.length) throw error;
      }
    }
    toast(existing.length ? "มีรายการเป็นเพื่อนหรือคำขอเดิมอยู่แล้ว อัปเดตสถานะล่าสุดให้แล้ว" : "ส่งคำขอแล้ว");
    if (!$("page-people").hidden) await loadPeople(friendId);
    loadRail();
  } catch (error) { toast(error.message, true); }
  finally { sendingFriendRequests.delete(friendId); setBusy(button, false); }
}
function cancelRequestButton(request) {
  return h("button", { class: "small", type: "button",
    onclick: (event) => cancelFriendRequest(request, event.currentTarget) }, "ยกเลิกคำขอ");
}

const cancellingRequests = new Set();
async function cancelFriendRequest(request, button) {
  const id = request.friendship_id;
  if (cancellingRequests.has(id)) return;
  cancellingRequests.add(id);
  setBusy(button, true);
  try {
    const removed = await api("friendship?friendship_id=eq." + id + "&user_id=eq." + me.user_id + "&status=eq.pending",
      "DELETE", null, true, "return=representation");
    toast(removed?.length ? "ยกเลิกคำขอแล้ว" : "คำขอนี้ไม่ได้อยู่ในสถานะรอตอบรับแล้ว");
    if (!$("page-people").hidden) await loadPeople(request.friend_id);
  } catch (error) { toast(error.message, true); }
  finally { cancellingRequests.delete(id); setBusy(button, false); }
}

function friendshipPairFilter(friendId) {
  const myId = me.user_id;
  return "or=(and(user_id.eq." + myId + ",friend_id.eq." + friendId +
    "),and(user_id.eq." + friendId + ",friend_id.eq." + myId + "))";
}

function getFriendshipPair(friendId) {
  return api("friendship?select=friendship_id,user_id,friend_id,status&" + friendshipPairFilter(friendId));
}

const removingFriends = new Set();
function unfriendButton(person) {
  return h("button", { class: "small", type: "button",
    "aria-haspopup": "dialog",
    "aria-label": "เลิกเป็นเพื่อนกับ " + fullName(person),
    onclick: (event) => unfriend(person, event.currentTarget) }, "เลิกเป็นเพื่อน");
}

function confirmUnfriend(person) {
  const dialog = h("dialog", { class: "confirm-dialog", "aria-labelledby": "unfriend-title",
    "aria-describedby": "unfriend-description" },
    h("h2", { id: "unfriend-title" }, "เลิกเป็นเพื่อน?"),
    h("p", { id: "unfriend-description" }, "คุณต้องการเลิกเป็นเพื่อนกับ " + fullName(person) + " หรือไม่"),
    h("form", { method: "dialog", class: "confirm-actions" },
      h("button", { type: "submit", value: "cancel", autofocus: "" }, "ยกเลิก"),
      h("button", { type: "submit", value: "unfriend", class: "danger" }, "เลิกเป็นเพื่อน")));
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => {
      const confirmed = dialog.returnValue === "unfriend";
      dialog.remove();
      resolve(confirmed);
    }, { once: true });
    dialog.showModal();
  });
}

async function unfriend(person, button) {
  const id = person.user_id;
  if (removingFriends.has(id)) return;
  removingFriends.add(id);
  try {
    if (!await confirmUnfriend(person)) return;
    setBusy(button, true);
    const removed = await api("friendship?status=eq.accepted&" + friendshipPairFilter(id),
      "DELETE", null, true, "return=representation");
    toast(removed?.length ? "เลิกเป็นเพื่อนแล้ว" : "สถานะเพื่อนรายการนี้เปลี่ยนไปแล้ว");
    loadRail();
    try {
      if (!$("page-people").hidden) await loadPeople(id);
      if (!$("page-member").hidden && new URL(location.href).searchParams.get("id") === String(id)) await loadMemberProfile(String(id));
    } catch (error) { toast("อัปเดตรายชื่อเพื่อนไม่สำเร็จ: " + error.message, true); }
  } catch (error) { toast(error.message, true); }
  finally { removingFriends.delete(id); setBusy(button, false); }
}

async function changeFriendship(id, status) {
  try {
    const rows = await api("friendship?friendship_id=eq." + id + "&friend_id=eq." + me.user_id + "&status=eq.pending",
      "PATCH", { status, updated_at: new Date().toISOString() });
    toast(rows?.length ? "อัปเดตคำขอแล้ว" : "คำขอนี้ไม่ได้อยู่ในสถานะรอตอบรับแล้ว");
    loadRail();
    if (!$("page-people").hidden) await loadPeople();
  }
  catch (e) { toast(e.message, true); }
}
// ไอคอนตามชนิดการแจ้งเตือนที่มีจริงในฐานข้อมูล: like, comment, message, poke, friend_request
const NOTIF_ICON = { like: "heart", comment: "comment", message: "message", poke: "hand", friend_request: "userplus" };
async function loadNotifications() {
  if (!$("notifications-list").children.length) $("notifications-list").replaceChildren(...skeletonCards(2));
  const rows = await api("notification?select=notification_id,type,message,is_read,created_at&user_id=eq." + me.user_id + "&order=created_at.desc&limit=60");
  const list = $("notifications-list"); list.replaceChildren();
  if (!rows.length) list.append(stateBox("bell", "ยังไม่มีการแจ้งเตือน", "เมื่อมีคนถูกใจ คอมเมนต์ หรือส่งคำขอเป็นเพื่อน จะแสดงที่นี่"));
  for (const n of rows) list.append(h("article", { class: "card notification-item" + (n.is_read ? "" : " unread") },
    h("span", { class: "notif-ico" }, ico(NOTIF_ICON[n.type] || "bell", 20)),
    h("div", { class: "grow" }, h("strong", {}, n.message), h("div", { class: "when" }, fmt(n.created_at))),
    !n.is_read ? h("button", { class: "small", type: "button", onclick: () => markNotification(n.notification_id) }, ico("check", 16), "อ่านแล้ว") : h("span", { class: "badge" }, "อ่านแล้ว")));
}
async function markNotification(id) {
  try { await api("notification?notification_id=eq." + id + "&user_id=eq." + me.user_id, "PATCH", { is_read: true }); await loadNotifications(); refreshNotifDot(); }
  catch (e) { toast(e.message, true); }
}
function renderProfilePosts(list, person, posts, counts, emptyMessage) {
  const likes = new Map(counts.map((row) => [row.post_id, row.total_likes]));
  const name = fullName(person);
  list.replaceChildren(...posts.map((post) => h("article", { class: "card feed-post" },
    h("div", { class: "post-head" }, postIdentity(person, name, fmt(post.created_at))),
    h("div", { class: "post-body" }, post.content),
    h("div", { class: "post-social-count" }, h("span", {}, ico("heart", 16), (likes.get(post.post_id) || 0) + " คนถูกใจ")))));
  if (!posts.length) list.append(stateBox("edit", "ยังไม่มีโพสต์", emptyMessage));
}

async function loadMemberProfile(id) {
  const content = $("member-content");
  if (!/^[1-9]\d{0,9}$/.test(id || "") || Number(id) > 2147483647) {
    content.replaceChildren(stateBox("user", "ไม่พบโปรไฟล์นี้"));
    return;
  }
  content.replaceChildren(...skeletonCards(2));
  const [member] = await api("users?select=user_id,username,first_name,last_name,profile_picture,profile_private,student_status&user_id=eq." + id);
  if (!member) {
    content.replaceChildren(stateBox("user", "ไม่พบโปรไฟล์นี้"));
    return;
  }
  const [posts, accepted] = await Promise.all([
    api("v_post_detail?select=post_id,content,created_at&user_id=eq." + id + "&order=created_at.desc,post_id.desc&limit=50"),
    api("friendship?select=friendship_id&status=eq.accepted&limit=1&" + friendshipPairFilter(id))
  ]);
  const counts = posts.length ? await api("v_post_like_count?select=post_id,total_likes&post_id=in.(" + posts.map((post) => post.post_id).join(",") + ")") : [];
  const name = fullName(member);
  const list = h("div", {});
  if (member.profile_private && !accepted.length && !isStaff()) {
    list.append(stateBox("lock", "โปรไฟล์ส่วนตัว", "เฉพาะเพื่อนของ " + name + " ที่ดูโพสต์ได้"));
  } else renderProfilePosts(list, member, posts, counts, "โพสต์ของ " + name + " จะแสดงที่นี่");
  content.replaceChildren(
    h("div", { class: "card profile-card" },
      h("div", { class: "profile-banner member-banner", "aria-hidden": "true" }),
      h("div", { class: "profile-id" }, avatarEl(member, name, "xl"),
        h("div", {}, h("h1", {}, name), h("p", { class: "muted" }, "@" + member.username),
          member.student_status === "verified" ? h("span", { class: "badge ok" }, "ยืนยันนักศึกษาแล้ว") : null),
        accepted.length ? unfriendButton(member) : null)),
    h("h2", { class: "section-title" }, "โพสต์ล่าสุด"),
    list);
}

async function loadMyProfile() {
  const avatar = avatarEl(me, fullName(me), "xl");
  avatar.id = "myprofile-avatar";
  $("myprofile-avatar").replaceWith(avatar);
  $("myprofile-name").textContent = fullName(me);
  $("myprofile-handle").textContent = "@" + me.username + (isStaff() ? " · " + me.role : "");
  $("myprofile-bio").textContent = me.bio || "ยังไม่มีคำแนะนำตัว";
  const [posts, counts, links, photos, verification] = await Promise.all([
    api("v_post_detail?select=*&user_id=eq." + me.user_id + "&order=created_at.desc&limit=50"),
    api("v_post_like_count?select=post_id,total_likes"),
    api("friendship?select=friendship_id&status=eq.accepted"),
    api("photo?select=photo_url,caption&user_id=eq." + me.user_id + "&order=created_at.desc&limit=30").catch(() => []),
    api("users?select=student_status&user_id=eq." + me.user_id)
  ]);
  $("myprofile-verification").textContent = ({ verified: "ยืนยันนักศึกษาแล้ว", rejected: "คำขอยืนยันนักศึกษาถูกปฏิเสธ" })[verification[0]?.student_status] || "รอ Admin ตรวจยืนยันสถานะนักศึกษา";
  $("myprofile-stats").replaceChildren(h("span", {}, h("b", {}, posts.length), " โพสต์"), h("span", {}, h("b", {}, links.length), " เพื่อน"));
  $("myprofile-about").replaceChildren(
    h("dt", {}, "ชื่อผู้ใช้"), h("dd", {}, "@" + me.username),
    h("dt", {}, "ชื่อ-นามสกุล"), h("dd", {}, [me.first_name, me.last_name].filter(Boolean).join(" ")),
    h("dt", {}, "แนะนำตัว"), h("dd", {}, me.bio || "-"));
  const grid = $("myprofile-photos"); grid.replaceChildren();
  for (const ph of photos) { const u = safeImageUrl(ph.photo_url); if (u) grid.append(h("img", { src: u, alt: ph.caption || "รูปภาพ", loading: "lazy", referrerpolicy: "no-referrer" })); }
  if (!grid.children.length) grid.append(h("p", { class: "empty" }, "ยังไม่มีรูปภาพ"));
  renderProfilePosts($("myprofile-posts"), me, posts, counts, "โพสต์ของคุณจะแสดงที่นี่");
}
function setProfileTab(name) {
  document.querySelectorAll("[data-ptab]").forEach((b) => { const on = b.dataset.ptab === name; b.classList.toggle("active", on); b.setAttribute("aria-selected", String(on)); });
  for (const t of ["posts", "about", "photos"]) $("ptab-" + t).hidden = t !== name;
}
// แถบด้านขวา: คำขอเป็นเพื่อนที่รอตอบรับ และเพื่อนของฉัน (อ่านจากตาราง friendship/users ที่มีอยู่)
async function loadRail() {
  try {
    const [reqs, fr] = await Promise.all([
      api("friendship?select=friendship_id,user_id&friend_id=eq." + me.user_id + "&status=eq.pending&limit=5"),
      api("friendship?select=user_id,friend_id&status=eq.accepted&limit=5")
    ]);
    const friendIds = fr.map((f) => (f.user_id === me.user_id ? f.friend_id : f.user_id));
    const ids = [...new Set([...reqs.map((l) => l.user_id), ...friendIds])];
    const users = ids.length ? await api("users?select=user_id,username,first_name,last_name,profile_picture&user_id=in.(" + ids.join(",") + ")") : [];
    const byId = new Map(users.map((u) => [u.user_id, u]));
    const rq = $("rail-requests"); rq.replaceChildren();
    for (const f of reqs) {
      const u = byId.get(f.user_id); if (!u) continue;
      rq.append(h("div", { class: "rail-req" }, avatarEl(u, fullName(u), "sm"),
        h("span", { class: "info" }, fullName(u), h("small", {}, "@" + u.username)),
        h("div", { class: "rail-actions" },
          h("button", { class: "primary small", type: "button", "aria-label": "ยอมรับคำขอของ " + fullName(u), onclick: () => changeFriendship(f.friendship_id, "accepted") }, ico("check", 16)),
          h("button", { class: "small", type: "button", "aria-label": "ปฏิเสธคำขอของ " + fullName(u), onclick: () => changeFriendship(f.friendship_id, "rejected") }, ico("x", 16)))));
    }
    if (!rq.children.length) rq.append(h("p", { class: "empty" }, "ไม่มีคำขอใหม่"));
    const fl = $("rail-friends"); fl.replaceChildren();
    for (const id of friendIds) { const u = byId.get(id); if (u) fl.append(h("div", { class: "rail-friend" }, avatarEl(u, fullName(u), "sm"), h("span", { class: "info" }, fullName(u), h("small", {}, "@" + u.username)))); }
    if (!fl.children.length) fl.append(h("p", { class: "empty" }, "ยังไม่มีเพื่อน"));
  } catch (e) { /* แถบข้างโหลดไม่ได้ ไม่กระทบหน้าหลัก */ }
}
function loadSettings() {
  $("settings-first").value = me.first_name || "";
  $("settings-last").value = me.last_name || "";
  $("settings-bio").value = me.bio || "";
  $("settings-profile-privacy").value = me.profile_private ? "private" : "public";
  paintThemeChoice();
}
function paintThemeChoice() {
  const cur = window.UI.effectiveTheme();
  document.querySelectorAll("[data-theme-set]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.themeSet === cur)));
}
async function saveSettings(ev) {
  ev.preventDefault();
  const first_name = $("settings-first").value.trim(), last_name = $("settings-last").value.trim(), bio = $("settings-bio").value.trim();
  const profile_private = $("settings-profile-privacy").value === "private";
  if (!first_name || !last_name) return toast("กรอกชื่อและนามสกุล", true);
  setBusy($("settings-submit"), true);
  try { await api("users?user_id=eq." + me.user_id, "PATCH", { first_name, last_name, bio, profile_private, updated_at: new Date().toISOString() });
    Object.assign(me, { first_name, last_name, bio, profile_private }); toast("บันทึกโปรไฟล์แล้ว");
    $("whoami").textContent = first_name; $("menu-name").textContent = fullName(me); }
  catch (e) { toast(e.message, true); }
  finally { setBusy($("settings-submit"), false); }
}

/* ---------- เริ่มทำงาน ---------- */
function bind() {
  initChat();
  $("seg-login").addEventListener("click", () => setAuthMode("login"));
  $("seg-register").addEventListener("click", () => setAuthMode("register"));
  $("form-auth").addEventListener("submit", onAuthSubmit);
  $("form-profile").addEventListener("submit", onProfileSubmit);
  $("form-post").addEventListener("submit", createPost);
  $("post-content").addEventListener("input", updatePostCount);
  document.querySelectorAll(".js-logout").forEach((b) => b.addEventListener("click", logout));
  $("btn-refresh").addEventListener("click", () => goPage("dashboard"));
  document.querySelectorAll("[data-page]").forEach((b) => b.addEventListener("click", (ev) => {
    ev.preventDefault();
    if (b.dataset.focus === "post") {
      $("feed-search").value = "";
      if (!$("page-feed").hidden) { filterLoadedPosts(); $("post-content").focus(); return; }
    }
    goPage(b.dataset.page).then(() => { if (b.dataset.focus === "post") $("post-content").focus(); });
  }));
  document.querySelectorAll("[data-ptab]").forEach((b) => b.addEventListener("click", () => setProfileTab(b.dataset.ptab)));
  $("feed-search").addEventListener("input", filterLoadedPosts);
  $("top-search").addEventListener("submit", (ev) => { ev.preventDefault(); filterLoadedPosts(); });
  for (const mode of ["people", "posts"]) $("feed-search-" + mode).addEventListener("click", () => {
    searchMode = mode;
    filterLoadedPosts();
  });
  $("quick-chat-close").addEventListener("click", () => closeQuickChat());
  $("quick-chat-form").addEventListener("submit", sendQuickMessage);
  $("feed-chat").addEventListener("keydown", (ev) => { if (ev.key === "Escape") closeQuickChat(); });
  $("people-search").addEventListener("input", filterPeople);
  $("form-settings").addEventListener("submit", saveSettings);
  $("notifications-refresh").addEventListener("click", loadNotifications);
  // เมนูบัญชี, เมนูมือถือ, เมนูตัวเลือกของโพสต์ (ผูก listener ระดับ document ครั้งเดียว)
  window.UI.setupMenu($("account-btn"), $("account-menu"));
  $("btn-more").addEventListener("click", (ev) => { ev.stopPropagation(); const sh = $("mobile-sheet"); sh.hidden = !sh.hidden; $("btn-more").setAttribute("aria-expanded", String(!sh.hidden)); });
  $("mobile-sheet").addEventListener("click", () => { $("mobile-sheet").hidden = true; $("btn-more").setAttribute("aria-expanded", "false"); });
  document.addEventListener("click", (ev) => { closePostMenus(); const sh = $("mobile-sheet"); if (!sh.hidden && !sh.contains(ev.target) && !$("btn-more").contains(ev.target)) { sh.hidden = true; $("btn-more").setAttribute("aria-expanded", "false"); } });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape") closePostMenus(); });
  document.addEventListener("unilink:theme", paintThemeChoice);
  // ปุ่มแสดง/ซ่อนรหัสผ่าน
  document.querySelectorAll(".pw-toggle").forEach((b) => b.addEventListener("click", () => {
    setPasswordVisibility(b, $(b.dataset.for).type === "password");
  }));
}

async function start() {
  bind();
  session = loadSession();
  if (!session) { showAuth(); return; }
  try { await afterSignedIn(); } catch (e) { clearSession(); showAuth(); }
}
start();
setInterval(() => {
  if (session && me && !document.hidden && !$("page-feed").hidden) loadFeedSidebar();
}, 20000);
