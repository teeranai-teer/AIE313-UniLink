# UniLink + UniMessager (AIE313 Database System Mini Project)

สมาชิก: Tonn (UniLink: post, comment, like) · เก้า (UniMessager: conversation, message)
ฐานข้อมูลเดียวบน Supabase (PostgreSQL) · Supabase Auth · เว็บเรียก Supabase ผ่าน `fetch()` (REST)

## โครงสร้างโฟลเดอร์

```
frontend/                       เว็บ (HTML/CSS/JS ล้วน ไม่ต้อง build)
  index.html  style.css  app.js  config.js
backend/
  sql/                          รันตามลำดับเลข
    01_schema.sql               ตาราง 17 ตัว + RLS   (!! มีบล็อก DROP ท้ายหัวไฟล์ ห้ามรันเมื่อมีข้อมูลแล้ว)
    02_seed.sql                 ข้อมูลจำลอง
    03_views.sql                15 views + policy ของ moderator
    04_chat_reader.sql          role chat_reader + ฟังก์ชัน chat_run_query (Chat LLM)
    05_replies_and_moderation.sql  ตอบกลับคอมเมนต์และเครื่องมือจัดการของผู้ดูแล
    06_student_privacy_and_chat.sql  บัญชีนักศึกษา โปรไฟล์ส่วนตัว สิทธิ์ลบโพสต์ และการตั้งค่าแชท
    07_report_update_staff.sql  policy ให้ admin/moderator แก้สถานะ report ได้ตรง (ตรงกับที่ใช้บน Supabase)
    08_views_after_moderation.sql  คืน v_post_detail / v_comment_detail เป็นเวอร์ชันหลัง 05 (รันตามหลัง 03 ทุกครั้งที่รัน 03 ซ้ำ)
    analysis_queries.sql        SQL วิเคราะห์ Q1-Q16 (รันทีละคำสั่ง)
  supabase/functions/chat/      Edge Function ของ Chat (Text-to-SQL ผ่าน Groq)
  tests/                        ชุดทดสอบตัวตรวจ SQL 18 กรณี (ดู README.txt ในโฟลเดอร์)
  dataset/                      Dataset zip (CSV 16 ตาราง + 02_seed.sql)
docs/                           เอกสาร Normalization, Relational Schema, เอกสารเดิมที่แก้แล้ว, ER diagram
```

## ลำดับรัน SQL (โปรเจกต์ Supabase ใหม่)
`01_schema.sql` → `02_seed.sql` → `03_views.sql` → `04_chat_reader.sql` → `05_replies_and_moderation.sql` → `06_student_privacy_and_chat.sql` → `07_report_update_staff.sql` → `08_views_after_moderation.sql`
(ใน Supabase > SQL Editor) ถ้าโปรเจกต์มีข้อมูลอยู่แล้ว **ห้ามรัน 01 และ 02 ซ้ำ**

สำหรับโปรเจกต์ที่รัน 01–04 แล้ว ให้รัน `05_replies_and_moderation.sql` หนึ่งครั้งก่อนอัปเดตหน้าเว็บ สคริปต์เพิ่มฟิลด์คำตอบและสิทธิ์ผู้ดูแลโดยเก็บข้อมูลเดิม

สำหรับโปรเจกต์ที่รัน 05 แล้ว ให้รัน `06_student_privacy_and_chat.sql` หนึ่งครั้งก่อนอัปเดตหน้าเว็บ การสมัครใหม่รับเฉพาะ `@bumail.net` และควรเปิด Confirm email ใน Supabase Auth เพื่อพิสูจน์ว่าผู้สมัครเข้าถึงอีเมลได้ก่อนให้ Admin ตรวจ บัญชีเดิมใช้ได้และจะเริ่มต้นด้วยสถานะรอตรวจ การตั้งค่าแชทเดิมในเบราว์เซอร์จะซิงก์เมื่อกดบันทึกครั้งแรก

**คำเตือน: ห้ามรัน `03_views.sql` ซ้ำบนฐานข้อมูลที่รัน 05 ไปแล้ว** เพราะ 03 ลบแล้วสร้าง `v_post_detail` และ `v_comment_detail` ใหม่เป็นเวอร์ชันก่อน 05 ผลคือคอมเมนต์โหลดไม่ได้ (HTTP 400 เพราะขาด `parent_comment_id`) และโพสต์ที่ moderator ซ่อนไว้กลับมาโผล่ในฟีด ถ้าจำเป็นต้องรัน 03 ซ้ำ ให้รัน `08_views_after_moderation.sql` ตามหลังทันที (03 จะคืนสิทธิ์ให้ `chat_reader` ให้เองถ้ามี role นี้อยู่แล้ว)

สำหรับโปรเจกต์ที่รัน 06 แล้ว ให้รัน `07_report_update_staff.sql` หนึ่งครั้ง (รันซ้ำได้) ไฟล์ 08 ใช้เฉพาะกรณีรัน 03 ซ้ำตามคำเตือนด้านบน

## ความลับ (ห้ามใส่ใน Repo)
- Edge Function อ่าน Groq API Key จาก Secret ชื่อ **`UniLink_chat_key`** (Supabase > Edge Functions > Secrets)
  (ไม่ใช่ `GROQ_API_KEY`)
- `frontend/config.js` มีเฉพาะ URL ของโปรเจกต์และ publishable key (กุญแจสาธารณะ) ไม่มี secret/service_role
  — รอยืนยันกับอาจารย์ว่า publishable key นับเป็น "API key" หรือไม่
- ห้ามใส่รหัสผ่านบัญชีทดสอบใน Repo

## Role ของผู้ใช้
- เจ้าของโปรเจกต์กำหนดบัญชี Admin ผ่าน SQL Editor
- Admin แต่งตั้งหรือถอดบทบาท Moderator ในหน้า Staff Dashboard ได้ และดู Audit log ได้
- Moderator และ Admin ตรวจรายงาน เปลี่ยนสถานะ และซ่อนหรือคืนโพสต์ที่ถูกรายงานได้
- ฐานข้อมูลตรวจบทบาทผู้เรียกและบันทึกการจัดการทุกครั้งที่สำเร็จ ส่วนแท็บ Chat ตรวจบทบาทที่ Edge Function

## รันเว็บในเครื่อง
เปิดโฟลเดอร์ `frontend/` ด้วย static server ใด ๆ เช่น `python3 -m http.server 8000` แล้วเปิด http://localhost:8000

## สถานะ
Deploy (GitHub → Docker Hub → Render) ยังไม่ได้ทำ: ยังไม่มี Dockerfile

## Deploy
ดูขั้นตอนเต็มใน [`DEPLOY.md`](DEPLOY.md) (GitHub → Docker Hub → Render): `Dockerfile`, `nginx/default.conf.template`, `.github/workflows/docker-publish.yml`