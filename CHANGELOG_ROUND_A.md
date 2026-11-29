# UniLink Round A — Change Log (frontend only)

ฐาน: UniLink_Feed_Facebook_Matcha_v1.5. โครงไฟล์เดิม (index.html, app.js, style.css, config.js), fetch() เท่านั้น ไม่มี framework.
**ไม่ได้แก้:** schema, RLS, SQL, Edge Function, config.js. ไม่ได้รันอะไรเขียนลง Supabase.

## ไฟล์ที่เปลี่ยน
| ไฟล์ | สิ่งที่เปลี่ยน |
|---|---|
| style.css | เขียนใหม่ทั้งไฟล์: โทเคน Matcha Latte light/dark, Poppins+Prompt (self-host), layout 3 คอลัมน์, responsive, โลโก้ตามธีม |
| index.html | header ใหม่ (โลโก้ SVG, ช่องค้นหา, เมนู, จุดแดงแจ้งเตือน), sidebar ซ้าย, rail ขวา (ทางลัด + คำขอเป็นเพื่อน), Login/Register แบ่ง 2 ฝั่ง, โปรไฟล์แบบแท็บ, ป้าย PENDING/ไม่พร้อมใช้งาน |
| app.js | เพิ่ม refreshNotifDot, loadRail, setProfileTab, ปรับ loadMyProfile (นับเพื่อน, แท็บเกี่ยวกับ/รูปภาพ), ผูก data-page ทุกปุ่ม, Enter ที่ช่องค้นหา = ไปหน้าเพื่อน. ตรรกะ API เดิมไม่เปลี่ยน |
| assets/ | โลโก้ SVG (UniLink + UniMessage), ฟอนต์ woff2 |

## NOT AVAILABLE (แสดงข้อความ ไม่มีปุ่มหลอก)
อัปโหลดรูป/ความรู้สึก/เช็กอินในโพสต์, เปลี่ยนรหัสผ่าน/ความเป็นส่วนตัว/ภาษา, Trending, Community.
**ยังไม่ได้ทำใน Round A:** หน้า Post Detail แยก, หน้า Search แยก (ใช้ช่องค้นหา → หน้าเพื่อน), แก้ไขโปรไฟล์ผ่านรูป.
AI Assistant: สิทธิ์ข้อมูล = PENDING (ไม่แตะ)

## ผลทดสอบ
| รายการ | ผล | หลักฐาน |
|---|---|---|
| node --check app.js | PASS | รันแล้ว |
| Render ด้วย Playwright + ข้อมูลจำลอง (login, register, feed, dark, people, profile, dashboard, notifications, mobile; role user/admin) | PASS (ไม่มี pageerror/console error) | ภาพหน้าจอ |
| ใช้งานกับ Supabase จริง (login, โพสต์, ถูกใจ, คอมเมนต์, เพื่อน, แจ้งเตือน, role จริง) | **NOT VERIFIED** | sandbox ต่อ supabase.co ไม่ได้ |
| ตรวจ role moderator | NOT VERIFIED | |
| ฟอนต์ไทย Prompt บนเครื่องผู้ใช้ | NOT VERIFIED (render ใน sandbox ปกติ) | |

## ต้องรู้
- ข้อมูลในภาพทดสอบเป็นข้อมูลจำลอง ไม่ใช่ DB จริง
- ความปลอดภัยที่ยังค้าง (ยังไม่แก้): friendship_update ให้ฝ่ายใดก็อัปเดตได้, report ไม่มี UPDATE policy, audit_log ไม่มี policy, anon มี INSERT/UPDATE ทุกคอลัมน์บน users (เสี่ยง ต้อง REVOKE), CORS "*" ของ chat, leaked-password protection ปิด.
