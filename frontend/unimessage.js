// UniMessage — หน้าแชท ใช้ตาราง conversation / conversation_member / message / message_read ที่มีอยู่แล้ว
// เรียก Supabase ผ่าน fetch() เหมือน app.js (ไม่ใช้ไลบรารีเสริม) และใช้ session เดียวกับ UniLink (localStorage)
// ข้อจำกัดจาก RLS ของฐานข้อมูลจริง (ตรวจเมื่อ 2026-11-11):
//   - conversation_member อ่านได้เฉพาะแถวของตัวเอง => เห็นรายชื่อสมาชิกคนอื่นในห้องไม่ได้
//     ชื่อคู่สนทนาแชทส่วนตัวจึงหาจาก created_by / ผู้ส่งข้อความ / ค่าที่จำไว้ในเครื่องตอนสร้างห้อง
//   - ยังไม่มี Realtime ในโค้ดนี้ ใช้ polling ทุก 5 วินาที

const CFG = window.APP_CONFIG;
const REST = CFG.SUPABASE_URL + "/rest/v1/";
const AUTH = CFG.SUPABASE_URL + "/auth/v1/";
const POLL_MS = 5000;

let session = null, me = null;
let users = new Map();       // user_id -> แถว users
let convs = [];              // ห้องของฉัน
let lastMsgs = new Map();    // conversation_id -> ข้อความล่าสุด
let msgsByConv = new Map();  // conversation_id -> ข้อความทั้งหมดที่โหลดมา (ใช้หาคู่สนทนา/นับยังไม่ได้อ่าน)
let myReads = new Set();     // message_id ที่ฉันอ่านแล้ว
let current = null;          // conversation_id ที่เปิดอยู่
let busy = false;
let creating = false;
let sending = false;
let activePage = "messages";
let friendIds = [];
let threadRequest = 0;
let photoRequest = 0;
let photoOffset = 0;
let threadSnapshot = null;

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
const fmtTime = (s) => (s ? new Date(s + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? "" : "Z")).toLocaleString("th-TH", { dateStyle: "short", timeStyle: "short" }) : "");
function loadSession() { try { return JSON.parse(localStorage.getItem("unilink_session")); } catch (e) { return null; } }
function saveSession() { try { localStorage.setItem("unilink_session", JSON.stringify(session)); } catch (e) { /* ข้าม */ } }
function goLogin() { location.href = "index.html"; }

async function refreshToken() {
  if (!session || !session.refresh_token) return false;
  const res = await fetch(AUTH + "token?grant_type=refresh_token", { method: "POST", headers: { "Content-Type": "application/json", apikey: CFG.SUPABASE_KEY }, body: JSON.stringify({ refresh_token: session.refresh_token }) });
  if (!res.ok) return false;
  const d = await res.json();
  session = { access_token: d.access_token, refresh_token: d.refresh_token, uid: d.user.id };
  saveSession();
  return true;
}
async function api(path, method = "GET", body = null, retry = true, prefer = null) {
  const headers = { apikey: CFG.SUPABASE_KEY, "Content-Type": "application/json", Authorization: "Bearer " + session.access_token };
  if (method !== "GET" && method !== "DELETE") headers.Prefer = prefer || "return=representation";
  const res = await fetch(REST + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  if (res.status === 401 && retry && (await refreshToken())) return api(path, method, body, false, prefer);
  if (res.status === 401) { goLogin(); throw new Error("หมดเวลาเข้าสู่ระบบ"); }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(res.status === 403 || (data && data.code === "42501") ? "ไม่มีสิทธิ์ทำรายการนี้" : (data && (data.message || data.hint)) || "เกิดข้อผิดพลาด (" + res.status + ")");
  return data;
}

/* ---------- ชื่อและคู่สนทนา ---------- */
const messages = window.MessageData;
const nameOf = messages.name;
function peerOf(c) {
  return messages.peer(c, msgsByConv.get(c.conversation_id), me.user_id);
}
function titleOf(c) {
  return messages.title(c, msgsByConv, users, me.user_id);
}
function dayLabel(s) {
  const d = new Date(s + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? "" : "Z")), now = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  return same(d, now) ? "วันนี้" : same(d, y) ? "เมื่อวาน" : d.toLocaleDateString("th-TH", { dateStyle: "medium" });
}
const initialOf = (t) => (t || "U").trim().charAt(0).toUpperCase();
const previewOf = messages.preview;

/* ---------- โหลดข้อมูล ---------- */
async function loadAll() {
  const overview = await messages.overview(api, me.user_id);
  users = overview.users;
  convs = overview.chats;
  myReads = overview.reads;
  msgsByConv = overview.groups;
  lastMsgs = new Map([...msgsByConv].map(([id, rows]) => [id, rows[0]]));
  if (current !== null) {
    const openChat = convs.find((chat) => chat.conversation_id === current);
    if (openChat) renderThreadTitle(openChat);
    else resetThread();
  }
  renderList();
}
function unreadIn(c) { return messages.unread(msgsByConv.get(c.conversation_id), myReads, me.user_id); }
function prefsFor(c) { return messages.prefs(me.user_id, c.conversation_id); }
function renderList() {
  const box = $("convs"); box.replaceChildren();
  if (!convs.length) box.append(h("p", { class: "empty", style: "padding:16px" }, "ยังไม่มีการสนทนา กด \"แชทใหม่\" เพื่อเริ่ม"));
  const ordered = [...convs].sort((a, b) => Number(!!prefsFor(b).pin) - Number(!!prefsFor(a).pin));
  for (const c of ordered) {
    const t = titleOf(c), n = unreadIn(c).length, last = lastMsgs.get(c.conversation_id), prefs = prefsFor(c);
    box.append(h("button", { class: "conv-item" + (c.conversation_id === current ? " active" : ""), type: "button",
      "aria-current": c.conversation_id === current ? "true" : null, onclick: () => openConv(c.conversation_id) },
      h("span", { class: "avatar" }, initialOf(t)),
      h("span", { class: "info" }, h("span", { class: "name" }, t),
        h("span", { class: "last" }, (prefs.pin ? "ปักหมุด · " : "") + (prefs.mute ? "ปิดเสียง · " : "") + previewOf(last))),
      n ? h("span", { class: "unread" }, n > 99 ? "99+" : n) : null));
  }
  renderAlerts();
}

/* ---------- ห้องแชท ---------- */
function renderThreadTitle(c) {
  const t = titleOf(c);
  $("th-title").textContent = t + (c.conversation_type === "group" ? " (กลุ่ม)" : "");
  $("th-avatar").textContent = initialOf(t);
}

function resetThread() {
  current = null;
  threadSnapshot = null;
  $("msg-shell").classList.remove("in-thread");
  $("thread-head").hidden = true;
  $("thread-form").hidden = true;
  $("msg-input").value = "";
  $("thread-body").replaceChildren(h("div", { class: "thread-empty" }, window.UI.icon("message", 34),
    h("h2", {}, "เลือกการสนทนา"), h("p", {}, "เลือกแชทจากรายการ หรือเริ่มแชทใหม่กับเพื่อน")));
  closeSettings(false);
}

async function openConv(id) {
  const c = convs.find((x) => x.conversation_id === id);
  if (!c) return;
  showMessagePage("messages");
  if (id !== current) {
    closeSettings(false);
    $("msg-input").value = "";
    $("thread-body").replaceChildren(h("div", { class: "thread-empty" }, "กำลังโหลดข้อความ…"));
    threadSnapshot = null;
  }
  current = id;
  $("msg-shell").classList.add("in-thread");
  $("thread-head").hidden = false; $("thread-form").hidden = false;
  renderThreadTitle(c);
  renderList();
  try {
    await loadThread(true);
    if (current === id && activePage === "messages") $("msg-input").focus();
  } catch (e) { if (current === id) toast(e.message, true); }
}
async function loadThread(scroll) {
  if (current === null || activePage !== "messages") return;
  const id = current;
  const request = ++threadRequest;
  const isCurrent = () => id === current && request === threadRequest && activePage === "messages";
  const rows = await api("message?select=message_id,sender_id,content,message_type,sent_at,edited_at,deleted_at&conversation_id=eq." + id + "&order=sent_at.desc,message_id.desc&limit=100");
  if (!isCurrent()) return;
  rows.reverse();
  const mineIds = rows.filter((m) => m.sender_id === me.user_id).map((m) => m.message_id);
  const reads = mineIds.length ? await api("message_read?select=message_id,user_id&user_id=neq." + me.user_id + "&message_id=in.(" + mineIds.join(",") + ")") : [];
  if (!isCurrent()) return;
  const snapshot = JSON.stringify([rows, reads]);
  const readSet = new Set(reads.map((r) => r.message_id));
  const c = convs.find((x) => x.conversation_id === id);
  if (!c) return;
  const body = $("thread-body");
  const atBottom = scroll || body.scrollHeight - body.scrollTop - body.clientHeight < 80;
  if (snapshot !== threadSnapshot) {
    threadSnapshot = snapshot;
    body.replaceChildren();
    if (!rows.length) body.append(h("div", { class: "thread-empty" }, "ยังไม่มีข้อความ ส่งข้อความแรกได้เลย"));
    let prevSender = null, prevDay = null;
    for (const m of rows) {
      const day = dayLabel(m.sent_at);
      if (day !== prevDay) { body.append(h("div", { class: "date-sep" }, day)); prevDay = day; prevSender = null; }
      const mine = m.sender_id === me.user_id;
      if (!mine && c.conversation_type === "group" && prevSender !== m.sender_id) body.append(h("div", { class: "msender" }, nameOf(users.get(m.sender_id))));
      prevSender = m.sender_id;
      body.append(h("div", { class: "mbubble" + (mine ? " mine" : "") + (m.deleted_at ? " deleted" : "") , title: fmtTime(m.sent_at) }, previewOf(m)));
      body.append(h("div", { class: "mmeta" + (mine ? " mine" : "") }, fmtTime(m.sent_at) + (m.edited_at && !m.deleted_at ? " · แก้ไขแล้ว" : "") + (mine && !m.deleted_at ? (readSet.has(m.message_id) ? " · อ่านแล้ว" : " · ส่งแล้ว") : ""),
        mine && !m.deleted_at && m.message_type === "text" ? h("button", { class: "small ghost", type: "button", onclick: () => editMessage(m) }, "แก้ไข") : null,
        mine && !m.deleted_at ? h("button", { class: "small ghost", style: "border:0;padding:0 4px", type: "button", onclick: () => deleteMsg(m.message_id), "aria-label": "ลบข้อความ" }, window.UI.icon("trash", 14), "ลบ") : null));
    }
    if (atBottom) body.scrollTop = body.scrollHeight;
  }
  // ทำเครื่องหมายอ่านข้อความของคนอื่น
  const toRead = messages.unread(rows, myReads, me.user_id);
  if (toRead.length) {
    try {
      await messages.markRead(api, toRead, me.user_id);
      toRead.forEach((m) => myReads.add(m.message_id));
      renderList();
    } catch (e) { /* บันทึกสถานะอ่านไม่ได้ ไม่กระทบการอ่านข้อความ */ }
  }
}
async function sendMsg(ev) {
  ev.preventDefault();
  const input = $("msg-input"), id = current, original = input.value, content = original.trim();
  if (!content || id === null || sending) return;
  sending = true;
  const button = ev.currentTarget.querySelector("button");
  button.disabled = true;
  try {
    await api("message", "POST", { conversation_id: id, sender_id: me.user_id, content, message_type: "text" });
    if (current === id && input.value === original) input.value = "";
    if (current === id) await loadThread(true).catch(() => {});
    await loadAll().catch(() => {});
  } catch (e) { toast(e.message, true); }
  finally { sending = false; button.disabled = false; }
}
async function deleteMsg(id) {
  if (!confirm("ลบข้อความนี้?")) return;
  try { await api("message?message_id=eq." + id + "&sender_id=eq." + me.user_id, "PATCH", { deleted_at: new Date().toISOString() }); await loadThread(false); await loadAll(); }
  catch (e) { toast(e.message, true); }
}

function editMessage(message) {
  const input = h("textarea", { rows: 4, required: "", autofocus: "" }, message.content);
  const submit = h("button", { class: "primary", type: "submit" }, "บันทึก");
  const cancel = h("button", { type: "button", onclick: () => dialog.close() }, "ยกเลิก");
  const status = h("p", { role: "status", class: "muted" });
  const form = h("form", { onsubmit: async (event) => {
    event.preventDefault();
    const content = input.value.trim();
    if (!content) { status.textContent = "กรุณากรอกข้อความ"; return; }
    if (content === message.content) { dialog.close(); return; }
    submit.disabled = cancel.disabled = input.disabled = true;
    try {
      await api("rpc/edit_chat_message", "POST", { message_key: message.message_id, new_content: content }, true, "return=minimal");
      dialog.close();
      toast("แก้ไขข้อความแล้ว");
      await Promise.all([loadThread(false), loadAll()]);
    } catch (error) {
      if (dialog.open) status.textContent = error.message;
      else toast(error.message, true);
    } finally { submit.disabled = cancel.disabled = input.disabled = false; }
  } }, h("label", {}, "ข้อความ", input), status, h("div", { class: "confirm-actions" }, cancel, submit));
  const dialog = h("dialog", { class: "confirm-dialog", "aria-labelledby": "edit-message-title" },
    h("h2", { id: "edit-message-title" }, "แก้ไขข้อความ"), form);
  dialog.addEventListener("cancel", (event) => { if (submit.disabled) event.preventDefault(); });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

/* ---------- แชทใหม่ ---------- */
async function loadFriends() {
  const links = await api("friendship?select=user_id,friend_id&status=eq.accepted");
  friendIds = [...new Set(links.map((f) => f.user_id === me.user_id ? f.friend_id : f.user_id))];
  if (friendIds.some((id) => !users.has(id))) {
    const missing = friendIds.filter((id) => !users.has(id));
    const people = await api("users?select=user_id,username,first_name,last_name&user_id=in.(" + missing.join(",") + ")");
    people.forEach((person) => users.set(person.user_id, person));
  }
  return friendIds;
}

async function showNewChat() {
  $("newchat").hidden = false;
  const box = $("nc-friends"); box.replaceChildren(h("p", { class: "empty" }, "กำลังโหลดรายชื่อเพื่อน..."));
  try {
    const ids = await loadFriends();
    box.replaceChildren();
    if (!ids.length) box.append(h("p", { class: "empty" }, "ยังไม่มีเพื่อน เพิ่มเพื่อนที่หน้า UniLink ก่อน"));
    for (const id of ids) box.append(h("label", { class: "pick" }, h("input", { type: "checkbox", value: id }), nameOf(users.get(id))));
  } catch (e) { box.replaceChildren(h("p", { class: "empty" }, e.message)); }
}
async function createChat(ev) {
  ev.preventDefault();
  const picked = [...document.querySelectorAll("#nc-friends input:checked")].map((i) => Number(i.value));
  const name = $("nc-name").value.trim();
  await startChat(picked, name);
}
async function startChat(picked, name = "") {
  if (creating) return;
  if (!picked.length) return toast("เลือกเพื่อนอย่างน้อย 1 คน", true);
  const isGroup = !!name || picked.length > 1;
  if (isGroup && !name) return toast("กรอกชื่อกลุ่ม", true);
  if (!isGroup) { // แชทส่วนตัวกับคนเดิมมีอยู่แล้ว ให้เปิดห้องเดิม
    const ex = convs.find((c) => c.conversation_type === "private" && peerOf(c) === picked[0]);
    if (ex) { $("newchat").hidden = true; return openConv(ex.conversation_id); }
  }
  creating = true;
  try {
    const rows = await api("conversation", "POST", { conversation_type: isGroup ? "group" : "private", conversation_name: isGroup ? name : null, created_by: me.user_id });
    const cid = rows[0].conversation_id;
    await api("conversation_member", "POST", [{ conversation_id: cid, user_id: me.user_id, role: "admin" }, ...picked.map((u) => ({ conversation_id: cid, user_id: u, role: "member" }))], true, "return=minimal");
    if (!isGroup) messages.rememberPeer(cid, picked[0]);
    $("newchat").hidden = true; $("nc-name").value = "";
    await loadAll(); await openConv(cid);
  } catch (e) { toast(e.message, true); }
  finally { creating = false; }
}

/* ---------- ผู้คน / แจ้งเตือน / เมนู ---------- */
const pagePanels = { messages: "msg-shell", people: "msg-people", alerts: "msg-alerts", menu: "msg-menu" };
function showMessagePage(page) {
  activePage = page;
  for (const [name, id] of Object.entries(pagePanels)) $(id).hidden = name !== page;
  document.querySelectorAll("[data-msg-page]").forEach((button) => {
    const selected = button.dataset.msgPage === page;
    button.classList.toggle("active", selected);
    if (selected) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  if (page !== "messages") closeSettings(false);
}

async function showFriends() {
  const container = $("msg-people-results");
  container.replaceChildren(h("p", { class: "empty" }, "กำลังโหลดรายชื่อเพื่อน…"));
  try { await loadFriends(); renderFriends(); }
  catch (error) { container.replaceChildren(h("p", { class: "empty" }, error.message)); }
}

function renderFriends() {
  const q = $("msg-people-search").value.trim().toLocaleLowerCase();
  const list = $("msg-people-results");
  const filtered = friendIds.map((id) => users.get(id)).filter((user) => user
    && (nameOf(user) + " " + user.username).toLocaleLowerCase().includes(q));
  list.replaceChildren();
  for (const user of filtered) {
    const label = nameOf(user);
    list.append(h("div", { class: "msg-friend" }, h("span", { class: "avatar", "aria-hidden": "true" }, initialOf(label)),
      h("div", { class: "info" }, h("strong", {}, label), h("div", { class: "muted" }, "@" + user.username)),
      h("button", { class: "small primary", type: "button", "aria-label": "แชทกับ " + label,
        onclick: () => startChat([user.user_id]) }, window.UI.icon("message", 16), "แชท")));
  }
  if (!filtered.length) list.append(h("p", { class: "empty" }, q ? "ไม่พบเพื่อนที่ตรงกับคำค้น" : "ยังไม่มีเพื่อนในรายชื่อ"));
}

function renderAlerts() {
  const list = $("msg-alerts-list");
  list.replaceChildren();
  let total = 0;
  for (const chat of convs) {
    const unread = unreadIn(chat);
    if (!unread.length) continue;
    const muted = prefsFor(chat).mute;
    if (!muted) total += unread.length;
    const label = titleOf(chat);
    list.append(h("button", { class: "conv-item", type: "button", onclick: () => openConv(chat.conversation_id) },
      h("span", { class: "avatar", "aria-hidden": "true" }, initialOf(label)),
      h("span", { class: "info" }, h("span", { class: "name" }, label),
        h("span", { class: "last" }, previewOf(unread[0])),
        h("span", { class: "last" }, fmtTime(unread[0].sent_at) + (muted ? " · ปิดเสียง" : ""))),
      h("span", { class: "unread", "aria-label": `${unread.length} ข้อความยังไม่ได้อ่าน` }, unread.length)));
  }
  if (!list.children.length) list.append(h("p", { class: "empty" }, "อ่านครบทุกข้อความแล้ว"));
  $("msg-unread").hidden = total === 0;
  $("msg-unread").textContent = total > 99 ? "99+" : total;
  $("msg-unread").setAttribute("aria-label", `${total} ข้อความใหม่`);
}

/* ---------- ตั้งค่าและรูปที่ส่งในแชท ---------- */
function closeSettings(focus = true) {
  const drawer = $("thread-settings");
  if (drawer.hidden) return;
  drawer.hidden = true;
  ++photoRequest;
  $("btn-thread-settings").setAttribute("aria-expanded", "false");
  if (focus) $("btn-thread-settings").focus();
}

function openSettings() {
  if (current === null) return;
  if (!$("thread-settings").hidden) return closeSettings();
  const prefs = messages.prefs(me.user_id, current);
  $("thread-nickname").value = prefs.nickname || "";
  $("thread-pin").checked = !!prefs.pin;
  $("thread-mute").checked = !!prefs.mute;
  $("shared-photos").replaceChildren();
  $("shared-photos").hidden = true;
  photoOffset = 0;
  $("thread-settings").hidden = false;
  $("btn-thread-settings").setAttribute("aria-expanded", "true");
  $("close-thread-settings").focus();
  loadPhotos();
  loadGroupTools();
}

async function loadGroupTools() {
  const id = current;
  const chat = convs.find((item) => item.conversation_id === id);
  const section = $("thread-group-tools"), list = $("thread-group-members");
  section.hidden = chat?.conversation_type !== "group";
  if (section.hidden) return;
  $("rename-group-form").hidden = chat.created_by !== me.user_id;
  $("rename-group-input").value = chat.conversation_name || "";
  list.replaceChildren(h("li", {}, "กำลังโหลดสมาชิก…"));
  try {
    const members = await api("rpc/group_members", "POST", { room_key: id });
    if (id !== current || $("thread-settings").hidden) return;
    list.replaceChildren(...members.map((member) => h("li", {}, nameOf(member), member.is_leader ? " (หัวหน้ากลุ่ม)" : "")));
  } catch (error) {
    if (id === current) list.replaceChildren(h("li", {}, error.message));
  }
}

async function changeGroup(event, leave = false) {
  event.preventDefault();
  const id = current;
  const chat = convs.find((item) => item.conversation_id === id);
  if (chat?.conversation_type !== "group") return;
  const button = leave ? event.currentTarget : event.submitter || event.currentTarget.querySelector("button");
  if (button.disabled) return;
  const newName = $("rename-group-input").value.trim();
  if (!leave && !newName) { toast("กรุณากรอกชื่อกลุ่ม", true); return; }
  if (leave && !confirm("ออกจากกลุ่มนี้หรือไม่?")) return;
  button.disabled = true;
  try {
    await api(leave ? "rpc/leave_group" : "rpc/rename_group", "POST",
      leave ? { room_key: id } : { room_key: id, new_name: newName }, true, "return=minimal");
    if (leave && current === id) resetThread();
    toast(leave ? "ออกจากกลุ่มแล้ว" : "เปลี่ยนชื่อกลุ่มแล้ว");
    await loadAll();
    const updated = convs.find((item) => item.conversation_id === current);
    if (!leave && updated && current === id) renderThreadTitle(updated);
  } catch (error) { toast(error.message, true); }
  finally { button.disabled = false; }
}

async function loadPhotos() {
  const id = current;
  const request = ++photoRequest;
  const isCurrent = () => current === id && photoRequest === request && !$("thread-settings").hidden;
  const list = $("shared-photos"), status = $("shared-photos-status"), more = $("shared-photos-more");
  const size = 30;
  more.hidden = true;
  status.textContent = "กำลังโหลดรูป…";
  try {
    const photos = await api("attachment?select=attachment_id,file_name,file_url,created_at,message!inner(conversation_id,deleted_at)"
      + "&message.conversation_id=eq." + id + "&message.deleted_at=is.null&file_type=like.image%2F*&order=created_at.desc,attachment_id.desc"
      + "&limit=" + (size + 1) + "&offset=" + photoOffset);
    if (!isCurrent()) return;
    for (const photo of photos.slice(0, size)) {
      let url;
      try { url = new URL(photo.file_url); } catch { continue; }
      if (!["https:", "http:"].includes(url.protocol)) continue;
      const link = h("a", { href: url.href, target: "_blank", rel: "noopener noreferrer" },
        h("img", { src: url.href, alt: photo.file_name, loading: "lazy", referrerpolicy: "no-referrer" }),
        h("span", {}, photo.file_name));
      link.querySelector("img").addEventListener("error", (ev) => { ev.currentTarget.hidden = true; });
      list.append(h("li", {}, link));
    }
    list.hidden = !list.children.length;
    status.textContent = list.children.length ? "" : "ห้องนี้ยังไม่มีรูปให้แสดง";
    photoOffset += size;
    more.textContent = "ดูรูปเพิ่มเติม";
    more.hidden = photos.length <= size;
  } catch {
    if (!isCurrent()) return;
    status.textContent = "โหลดประวัติรูปไม่สำเร็จ";
    more.textContent = "ลองอีกครั้ง";
    more.hidden = false;
  }
}

async function saveThreadSettings(ev) {
  ev.preventDefault();
  const chat = convs.find((c) => c.conversation_id === current);
  if (!chat) return;
  const button = ev.submitter || ev.currentTarget.querySelector("button");
  if (button.disabled) return;
  button.disabled = true;
  try {
    await messages.savePrefs(api, me.user_id, chat.conversation_id, {
      nickname: $("thread-nickname").value.trim(), pin: $("thread-pin").checked, mute: $("thread-mute").checked
    });
    if (current === chat.conversation_id) {
      renderThreadTitle(chat);
      closeSettings();
    }
    renderList();
    toast("บันทึกการตั้งค่าแชทแล้ว");
  } catch (error) { toast(error.message, true); }
  finally { button.disabled = false; }
}

/* ---------- เริ่มทำงาน ---------- */
async function poll() {
  if (busy || document.hidden || !me) return;
  busy = true;
  try { await loadAll(); await loadThread(false); } catch (e) { /* รอบถัดไปลองใหม่ */ } finally { busy = false; }
}
async function start() {
  session = loadSession();
  if (!session) return goLogin();
  try {
    const rows = await api("users?select=user_id,username,first_name,last_name,role&auth_id=eq." + session.uid);
    if (!rows.length) return goLogin();
    me = rows[0];
    $("whoami").textContent = me.username;
    $("btn-new").addEventListener("click", showNewChat);
    $("nc-cancel").addEventListener("click", () => ($("newchat").hidden = true));
    $("newchat").addEventListener("submit", createChat);
    $("thread-form").addEventListener("submit", sendMsg);
    $("msg-input").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("thread-form").requestSubmit(); } });
    $("btn-back").addEventListener("click", () => { resetThread(); renderList(); });
    $("btn-thread-settings").addEventListener("click", openSettings);
    $("close-thread-settings").addEventListener("click", () => closeSettings());
    $("thread-settings").addEventListener("keydown", (ev) => { if (ev.key === "Escape") closeSettings(); });
    $("thread-options").addEventListener("submit", saveThreadSettings);
    $("rename-group-form").addEventListener("submit", changeGroup);
    $("leave-group-button").addEventListener("click", (event) => changeGroup(event, true));
    $("shared-photos-more").addEventListener("click", loadPhotos);
    $("msg-people-search").addEventListener("input", renderFriends);
    document.querySelectorAll("[data-msg-page]").forEach((button) => button.addEventListener("click", () => {
      const page = button.dataset.msgPage;
      showMessagePage(page);
      if (page === "people") showFriends();
      if (page === "alerts") renderAlerts();
    }));
    await loadAll();
    setInterval(poll, POLL_MS);
  } catch (e) { toast(e.message, true); }
}
start();
