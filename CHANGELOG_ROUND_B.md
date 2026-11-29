# UniLink Round B — Change Log (frontend only)

**ไม่ได้แก้ Supabase เลย** (อ่านอย่างเดียว) SQL ที่เสนอยังไม่ได้รัน: `db_changes_proposed.sql` (รอผู้ใช้สั่งรันเอง/อนุมัติ)

## ไฟล์ใหม่/ที่เปลี่ยน
| ไฟล์ | สิ่งที่ทำ |
|---|---|
| unimessage.html / unimessage.js | หน้าแชทแยก: รายการห้อง, แชทส่วนตัว/กลุ่ม, ส่งข้อความ, ลบข้อความตัวเอง (soft delete), สถานะอ่าน, polling 5 วินาที, สร้างแชทใหม่จากรายชื่อเพื่อน |
| staff.html / staff.js | แดชบอร์ดแยก Moderator (ภาพรวม/รายงาน/โพสต์ที่ถูกรายงาน/ประวัติ) และ Admin (ภาพรวม/ผู้ใช้/ระบบ/Audit log) กราฟแท่ง+เส้น+ปุ่มสลับตาราง |
| style.css | เพิ่มสไตล์แชทและกราฟ |
| app.js | ลิงก์ไป UniMessage/Staff, แก้เวลา (ต่อ Z ให้ timestamp without tz — เดิมแสดงคลาดเวลา UTC), ปุ่มเพิ่มเพื่อนหลังถูกปฏิเสธ (เดิมกดแล้ว error เพราะ UNIQUE) |

## ข้อจำกัด / NOT AVAILABLE
- ไฟล์แนบ/รูปในแชท: ไม่ทำรอบนี้
- conversation_member อ่านได้เฉพาะแถวตัวเอง (RLS จริง) → เห็นสมาชิกคนอื่นไม่ได้ ชื่อคู่แชทส่วนตัวหาจาก created_by / ผู้ส่งข้อความ / ค่าที่จำไว้ในเบราว์เซอร์ตอนสร้างห้อง; ถ้าเปลี่ยนเครื่องและยังไม่มีใครตอบ ห้องที่ตัวเองสร้างจะแสดงเป็น "แชท #id" แก้จริงต้องเพิ่ม policy (ยังไม่ได้เสนอ SQL)
- ปุ่มเปลี่ยนสถานะรายงาน: ใช้ไม่ได้จนกว่ามี UPDATE policy (จะแจ้ง "ไม่มีสิทธิ์")
- Audit log: แสดง NOT AVAILABLE จนกว่ามี policy อ่าน
- ban/suspend, ประวัติค้นหา, สถิติการใช้งาน, สถานะตรวจโพสต์, สถิติข้อความทั้งระบบ: NOT AVAILABLE
- ขอบเขตข้อมูล Admin/Moderator: PENDING (ไม่แสดงอีเมล/เนื้อหาข้อความ)

## ผลทดสอบ
| รายการ | ผล |
|---|---|
| node --check app.js / unimessage.js / staff.js | PASS |
| Render + flow ส่งข้อความ + เปิดแชท (mock, desktop+mobile) | PASS (ไม่มี pageerror) |
| Staff dashboard moderator/admin (mock) + ปุ่มรายงานเมื่อถูกปฏิเสธ 403 แสดงข้อความถูกต้อง | PASS |
| ใช้งานกับ Supabase จริง (ทุกหน้า) | NOT VERIFIED |
| สร้างห้องแชท (conversation + conversation_member) กับ RLS จริง | NOT VERIFIED |
| message_read upsert (on_conflict) กับ DB จริง | NOT VERIFIED |
