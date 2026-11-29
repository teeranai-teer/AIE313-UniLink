-- ============================================================
-- AIE313 Mini Project : UniLink + UniMessager
-- 04_chat_reader.sql  —  role และฟังก์ชันสำหรับ Chat LLM (ข้อ 34)  (PostgreSQL / Supabase)
-- ลำดับไฟล์ : 01_schema -> 02_seed -> 03_views -> 04_chat_reader
-- รันซ้ำได้ (ไม่ลบข้อมูล)
--
-- [นอกสไลด์] CREATE ROLE, GRANT ... TO role, SET ROLE, statement_timeout, ฟังก์ชัน PL/pgSQL
-- แนวคิด: Edge Function เรียกฟังก์ชันนี้ด้วย service_role ฟังก์ชันสลับเป็น chat_reader
--         ซึ่งอ่านได้เฉพาะ View v_chat_* (ตารางอื่นถูกปฏิเสธโดยฐานข้อมูล)
-- หมายเหตุ: SECURITY DEFINER สั่ง SET ROLE ไม่ได้ จึงใช้ SECURITY INVOKER
--          statement_timeout ในฟังก์ชันทดสอบแล้ว "ไม่มีผล" กับคำสั่งที่กำลังรัน (pg_sleep(8) ไม่ถูกตัด)
--          ความปลอดภัยจึงพึ่งตัวตรวจ SQL ใน Edge Function (ห้ามเรียกฟังก์ชันนอกรายการ เช่น pg_sleep)
-- ============================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chat_reader') THEN
    CREATE ROLE chat_reader NOLOGIN NOINHERIT;
  END IF;
END $$;

GRANT chat_reader TO postgres;
GRANT chat_reader TO service_role;

GRANT USAGE ON SCHEMA public TO chat_reader;
GRANT SELECT ON v_chat_user_posts, v_chat_post_likes, v_chat_report_status,
                v_chat_report_reason, v_chat_message_types, v_chat_attachment_stats
    TO chat_reader;

CREATE OR REPLACE FUNCTION chat_run_query(q TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
    result JSONB;
BEGIN
    IF q IS NULL OR q ~ ';' OR q !~* '^\s*(select|with)\s' THEN
        RAISE EXCEPTION 'chat_run_query: อนุญาตเฉพาะ SELECT คำสั่งเดียว';
    END IF;

    SET LOCAL ROLE chat_reader;
    SET LOCAL statement_timeout = '5s';

    EXECUTE 'SELECT COALESCE(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) FROM (SELECT * FROM ('
            || q || ') AS inner_q LIMIT 200) AS t'
        INTO result;

    RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION chat_run_query(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION chat_run_query(TEXT) TO service_role;
