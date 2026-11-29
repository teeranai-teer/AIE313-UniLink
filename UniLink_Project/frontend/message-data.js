window.MessageData = (() => {
  function stored(key) {
    try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
  }

  function name(user) {
    return (user && ([user.first_name, user.last_name].filter(Boolean).join(" ") || user.username)) || "ผู้ใช้";
  }

  function peer(chat, messages, userId) {
    if (chat.created_by !== userId) return chat.created_by;
    return (messages || []).find((m) => m.sender_id !== userId)?.sender_id
      ?? stored("unimsg_peer")[chat.conversation_id] ?? null;
  }

  function rememberPeer(id, userId) {
    try { localStorage.setItem("unimsg_peer", JSON.stringify({ ...stored("unimsg_peer"), [id]: userId })); } catch { /* ใช้ข้อมูลจากข้อความแทน */ }
  }

  function prefs(userId, id) {
    return stored("unimsg_preferences_" + userId)[id] || {};
  }

  function savePrefs(userId, id, values) {
    const key = "unimsg_preferences_" + userId;
    localStorage.setItem(key, JSON.stringify({ ...stored(key), [id]: values }));
  }

  function title(chat, groups, users, userId) {
    const id = chat.conversation_id;
    const nickname = prefs(userId, id).nickname;
    if (nickname) return nickname;
    if (chat.conversation_type === "group") return chat.conversation_name || "กลุ่ม #" + id;
    const other = peer(chat, groups.get(id), userId);
    return other ? name(users.get(other)) : "แชท #" + id;
  }

  function preview(message) {
    if (!message) return "ยังไม่มีข้อความ";
    if (message.deleted_at) return "ข้อความถูกลบ";
    return message.message_type === "text" ? message.content || "" : "[รูปภาพ/ไฟล์]";
  }

  function unread(messages, reads, userId) {
    return (messages || []).filter((m) => m.sender_id !== userId && !m.deleted_at && !reads.has(m.message_id));
  }

  async function overview(api, userId) {
    const [chats, messages, rows, people] = await Promise.all([
      api("conversation?select=conversation_id,conversation_type,conversation_name,created_by,created_at&order=created_at.desc&limit=100"),
      api("message?select=message_id,conversation_id,sender_id,content,message_type,sent_at,deleted_at&order=sent_at.desc,message_id.desc&limit=400"),
      api("message_read?select=message_id&user_id=eq." + userId + "&order=read_at.desc&limit=2000"),
      api("users?select=user_id,username,first_name,last_name")
    ]);
    const groups = new Map();
    for (const message of messages) {
      const id = message.conversation_id;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(message);
    }
    const recent = (chat) => new Date(groups.get(chat.conversation_id)?.[0].sent_at || chat.created_at).valueOf();
    chats.sort((a, b) => recent(b) - recent(a));
    return { chats, groups, reads: new Set(rows.map((r) => r.message_id)), users: new Map(people.map((u) => [u.user_id, u])) };
  }

  function markRead(api, messages, userId) {
    return api("message_read?on_conflict=message_id,user_id", "POST",
      messages.map((m) => ({ message_id: m.message_id, user_id: userId })),
      true, "return=minimal,resolution=ignore-duplicates");
  }

  return { name, peer, rememberPeer, prefs, savePrefs, title, preview, unread, overview, markRead };
})();
