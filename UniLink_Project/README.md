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
    analysis_queries.sql        SQL วิเคราะห์ Q1-Q16 (รันทีละคำสั่ง)
  supabase/functions/chat/      Edge Function ของ Chat (Text-to-SQL ผ่าน Groq)
  tests/                        ชุดทดสอบตัวตรวจ SQL 18 กรณี (ดู README.txt ในโฟลเดอร์)
  dataset/                      Dataset zip (CSV 16 ตาราง + 02_seed.sql)
docs/                           เอกสาร Normalization, Relational Schema, เอกสารเดิมที่แก้แล้ว, ER diagram
```

## ลำดับรัน SQL (โปรเจกต์ Supabase ใหม่)
`01_schema.sql` → `02_seed.sql` → `03_views.sql` → `04_chat_reader.sql`
(ใน Supabase > SQL Editor) ถ้าโปรเจกต์มีข้อมูลอยู่แล้ว **ห้ามรัน 01 และ 02 ซ้ำ**

## ความลับ (ห้ามใส่ใน Repo)
- Edge Function อ่าน Groq API Key จาก Secret ชื่อ **`UniLink_chat_key`** (Supabase > Edge Functions > Secrets)
  (ไม่ใช่ `GROQ_API_KEY`)
- `frontend/config.js` มีเฉพาะ URL ของโปรเจกต์และ publishable key (กุญแจสาธารณะ) ไม่มี secret/service_role
  — รอยืนยันกับอาจารย์ว่า publishable key นับเป็น "API key" หรือไม่
- ห้ามใส่รหัสผ่านบัญชีทดสอบใน Repo

## Role ของผู้ใช้
ตั้งได้เฉพาะผ่าน SQL Editor ของเจ้าของโปรเจกต์ (ผู้ใช้แก้ role ตัวเองผ่าน API ไม่ได้)
แท็บ Chat เห็นเฉพาะ admin / moderator และ Edge Function ตรวจ role ซ้ำฝั่งเซิร์ฟเวอร์ทุกคำขอ

## รันเว็บในเครื่อง
เปิดโฟลเดอร์ `frontend/` ด้วย static server ใด ๆ เช่น `python3 -m http.server 8000` แล้วเปิด http://localhost:8000

## สถานะ
Deploy (GitHub → Docker Hub → Render) ยังไม่ได้ทำ: ยังไม่มี Dockerfile

## Deploy
ดูขั้นตอนเต็มใน [`DEPLOY.md`](DEPLOY.md) (GitHub → Docker Hub → Render): `Dockerfile`, `nginx/default.conf.template`, `.github/workflows/docker-publish.yml`
