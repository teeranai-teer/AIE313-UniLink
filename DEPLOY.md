# คู่มือ Deploy: GitHub → Docker Hub → Render (+ Supabase)

เส้นทาง: push โค้ดขึ้น GitHub → GitHub Actions build Docker image ส่งขึ้น Docker Hub → Render ดึง image ไปรันเป็นเว็บ
เว็บเป็นไฟล์ static (nginx) เรียก Supabase ผ่าน `fetch()` จากเบราว์เซอร์ ส่วน Chat รันเป็น Edge Function บน Supabase (deploy แล้ว ไม่ต้องทำซ้ำ)

## สิ่งที่ต้องมีก่อน
- บัญชี GitHub, Docker Hub, Render
- ห้ามใส่ token/รหัสผ่าน/API key ในโค้ดหรือในแชท ทุกอย่างใส่เป็น **GitHub Secrets** เท่านั้น

## 1) สร้าง Repo บน GitHub และ push โค้ด
1. GitHub → New repository (ตั้งชื่อ เช่น `unilink`, เลือก Public ให้อาจารย์ดูโค้ดได้)
2. ในเครื่อง เปิดโฟลเดอร์ `UniLink_Project` แล้วรัน
```
git init
git add .
git commit -m "UniLink initial"
git branch -M main
git remote add origin https://github.com/<GITHUB_USERNAME>/<REPO_NAME>.git
git push -u origin main
```
3. ตรวจใน GitHub ว่าไม่มีไฟล์ลับ (`frontend/config.js` มีเฉพาะ URL และ publishable key ซึ่งเป็นกุญแจสาธารณะ)

## 2) Docker Hub: สร้าง Access Token
1. Docker Hub → Account settings → Personal access tokens → Generate new token
2. สิทธิ์: **Read & Write** แล้วคัดลอก token ไว้ชั่วคราว (แสดงครั้งเดียว)

## 3) ใส่ Secrets ใน GitHub Repo
Repo → Settings → Secrets and variables → Actions → New repository secret
| ชื่อ Secret | ค่า |
|---|---|
| `DOCKERHUB_USERNAME` | username ของ Docker Hub |
| `DOCKERHUB_TOKEN` | token จากข้อ 2 |
| `RENDER_DEPLOY_HOOK_URL` | (ทำหลังข้อ 5) URL ของ Deploy Hook จาก Render |

## 4) รัน Workflow ครั้งแรก
Repo → Actions → "Build and push Docker image" → Run workflow (หรือ push ใหม่เข้า `main`)
สำเร็จแล้วจะมี image `<DOCKERHUB_USERNAME>/unilink-web:latest` ใน Docker Hub
(repo ใน Docker Hub เป็น Public โดยค่าเริ่มต้น ทำให้ Render ดึงได้โดยไม่ต้องใส่รหัส)

## 5) Render: สร้าง Web Service จาก image
1. Render → New → Web Service → **Existing image**
2. Image URL: `docker.io/<DOCKERHUB_USERNAME>/unilink-web:latest`
3. Plan: Free, Region ใกล้ไทยที่สุด (Singapore)
4. ไม่ต้องตั้ง Environment Variable (พอร์ตถูกกำหนดให้อัตโนมัติ)
5. กด Create แล้วรอ deploy จะได้ URL แบบ `https://<ชื่อ>.onrender.com`
6. เพื่อให้ push แล้ว deploy อัตโนมัติ: Render → Settings → Deploy Hook คัดลอก URL ไปใส่ GitHub Secret `RENDER_DEPLOY_HOOK_URL`

## 6) ตั้งค่า Supabase ให้รู้จัก URL ของเว็บ
Supabase → Authentication → URL Configuration
- Site URL = URL ของ Render
- Redirect URLs = URL เดียวกัน (ถ้ามีหลายลิงก์ ใส่เพิ่ม)
(เกี่ยวกับลิงก์ในอีเมลยืนยัน ถ้าปิด Confirm email แล้วจะกระทบน้อยลง)

## 7) ทดสอบหลัง deploy (ทำทุกข้อ)
1. เปิด URL เว็บ ต้องเห็นหน้าเข้าสู่ระบบ
2. สมัครสมาชิกด้วยอีเมลจริง (ไม่ใช่ `@example.com`) แล้วเข้าใช้ได้
3. รูปโพสต์ (assets/photos) ขึ้นครบ
4. กดรายงานโพสต์ของคนอื่นได้
5. บัญชี admin/moderator เห็นแท็บ Chat และถามได้; user ทั่วไปไม่เห็นแท็บ Chat

## ข้อควรรู้
- Render แผน Free จะหลับเมื่อไม่มีคนใช้ ครั้งแรกหลังหลับใช้เวลาประมาณ 30–60 วินาที ให้เปิดเว็บอุ่นไว้ก่อนวันพรีเซนต์
- Supabase แผน Free จะ pause เมื่อไม่มีการใช้งานนาน ตรวจสถานะก่อนพรีเซนต์
- Secret ของ Chat ฝั่ง Supabase ชื่อ **`UniLink_chat_key`** (ไม่ใช่ `GROQ_API_KEY`) และไม่อยู่ใน Repo
