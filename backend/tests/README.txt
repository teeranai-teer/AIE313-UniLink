ทดสอบตัวตรวจ SQL ของ Edge Function chat (18 กรณี)
validator.ts = คัดลอกจาก backend/supabase/functions/chat/index.ts (ALLOWED_VIEWS, ALLOWED_CALLS, validateSql)
  ถ้าแก้ตัวตรวจใน index.ts ต้องคัดลอกมาอัปเดตไฟล์นี้ด้วย
วิธีรัน (ต้องมี Node.js 22.6 ขึ้นไป):
  node --experimental-strip-types test.ts
ผลที่คาดหวัง: ทุกบรรทัดขึ้น PASS และบรรทัดสุดท้ายเป็น ALL PASS
