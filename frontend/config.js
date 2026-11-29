// ค่าตั้งต้นของเว็บ — ใช้ได้เฉพาะ "กุญแจสาธารณะ" (publishable / anon key) เท่านั้น
// ห้ามใส่ secret key / service_role key / GROQ API key ในไฟล์นี้ (ไฟล์นี้อยู่ใน Repo)
// ความปลอดภัยของข้อมูลมาจาก RLS ในฐานข้อมูล ไม่ใช่การซ่อนกุญแจนี้ (ตามสไลด์บทที่ 9)
window.APP_CONFIG = {
  SUPABASE_URL: "https://mgfvnutkunknjdiiqlgh.supabase.co",
  SUPABASE_KEY: "sb_publishable_7GIwvF79hlOVOtE_444fog_Q6YxrqFd"
};
