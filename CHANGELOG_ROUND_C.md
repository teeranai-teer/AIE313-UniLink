# Round C — Frontend Redesign (frontend only)

## Scope guarantee (diff vs. uploaded original)
- `backend/`, `docs/`, `frontend/config.js`: byte-identical to the original (verified with `diff -rq` / `cmp`).
- No Supabase change was made in this round (no migration, no SQL write, no RLS/Edge Function change).
- No secrets / test credentials in source (grep'd).

## Files
Changed: `frontend/index.html`, `app.js`, `style.css` (rewritten). Created: `ui.js` (icons, theme, menu), `unimessage.html/.js`, `staff.html/.js`, `assets/` (logos, local Poppins/Prompt fonts), CHANGELOG A/B/C.

## Design system
Forest #304D3B, Deep #20382B, Matcha #A8BE91, Sage #DCE8C8, Ivory #F7F6EF; muted text #5F6E61 (darkened from brief for AA contrast); danger #B3402F. Dark theme: bg #121A15, surface #1A2520, primary = matcha. Header always deep forest. Poppins + Prompt (local), Lucide-style inline SVG icons, 180 ms transitions, `prefers-reduced-motion` honoured, mobile bottom nav + sheet.
Note: brief's Forest (#304D3B) differs from the earlier approved mockup (#526A4D); brief followed. One variable to revert.

## Pages
Login/Register (inline validation, password toggle, loading), Feed (greeting, composer + counter, post menu, gallery, like/comment, search, right rail), Friends, Profile (tabs), Notifications (icon per type), Settings (theme), Analytics (KPI + bars), AI Assistant (chips, typing indicator), UniMessage (date separators), Staff console (single-hue charts, table toggle).

## Preserved logic
All api()/auth/refresh, post CRUD, like, comment, friend request/accept/reject, notification read, settings save, dashboard views, AI chat Edge Function call, UniMessage polling (one 5 s timer), read marks, staff views. XSS-safe h() builder (textContent) kept. UTC "Z" timestamp fix and rejected-friend handling from Round A kept.
Removed: my own invented 2000-char limits (DB has none).

## Test results (mock Supabase via Playwright — NOT real Supabase)
73 PASS / 0 FAIL, 0 page/console errors: all user flows, auth validation, staff gating, dashboard, AI chat, UniMessage send/delete/read marker, staff console, no horizontal overflow at 320/390/768/1280/1920 in light+dark, mobile nav/sheet, focus ring, Escape closes menu.
NOT VERIFIED: anything against the real Supabase project (login, RLS outcomes, Edge Function `chat`), real browsers other than Chromium, screen-reader testing, Lighthouse.

## Known limitations (unchanged by design; need backend decisions)
- conversation_member readable only for own row → peer names inferred (created_by / sender / localStorage).
- Report status change and audit_log read fail until DB policies exist; UI shows error / NOT AVAILABLE.
- No ban, search history, usage stats, attachments in this version.
- AI Permission Matrix PENDING.
- Post Detail / global Search pages not built.

## Backend recommendations (NOT applied)
See `db_changes_proposed.sql` (sent separately, unapplied). Also: member-read policy for conversation_member, review anon grants, CORS, `rls_auto_enable`, leaked-password protection.

## Run
`cd frontend && python3 -m http.server 8123` → http://localhost:8123/index.html

## Patch หลังรับ Round C (แก้ 2 จุด ย้อนของ Round B ที่หายไป)
- `frontend/app.js` `safeImageUrl`: รับพาธรูปในโปรเจกต์ (`assets/photos/...`) ไม่ใช่แค่ URL เต็ม
- `frontend/app.js` ส่วนตอบ Chat: `replaceChildren(...[...].filter(Boolean))` กันข้อความ "null" ตอน Chat ปฏิเสธคำถาม
- เพิ่ม `frontend/assets/photos/` (รูป 12 รูปที่ผูกกับโพสต์)
- เมนู ⋯ ของโพสต์ผู้อื่น: เพิ่ม "รายงานโพสต์" (เลือกเหตุผล 5 แบบ) บันทึกลงตาราง `report` สถานะ pending (ไม่แก้โครงสร้าง DB)
- เพิ่มชุด deploy: `Dockerfile`, `nginx/default.conf.template`, `.dockerignore`, `.gitignore`, `.github/workflows/docker-publish.yml`, `DEPLOY.md`
