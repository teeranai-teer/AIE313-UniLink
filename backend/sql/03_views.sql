-- ============================================================
-- AIE313 Mini Project : UniLink + UniMessager
-- 03_views.sql  —  Views, นโยบายสิทธิ์ของ Moderator  (PostgreSQL / Supabase)
--
-- ลำดับไฟล์ : 01_schema.sql -> 02_seed.sql -> 03_views.sql
-- วิธีใช้ : วางทั้งไฟล์ใน Supabase > SQL Editor แล้วกด Run (รันซ้ำได้ ไม่มีข้อมูลหาย
--           เพราะ View ไม่เก็บข้อมูล)
--
-- แบ่งเป็น 3 ชุด
--   ชุด A  Views ทั่วไป            (v_post_detail ... v_attachment_stats)   ผู้ใช้ที่ล็อกอินเรียกได้
--   ชุด B  Views ของ Moderator     (v_report_status, v_report_reason, v_pending_post_reports)
--   ชุด C  Views สำหรับ Chat LLM   (v_chat_*)  สถิติอย่างเดียว ไม่มีเนื้อหาข้อความ/อีเมล
--
-- ที่มาของไวยากรณ์
--   อยู่ในสไลด์ (บทที่ 9) : CREATE VIEW ... WITH (security_invoker = true) AS SELECT, INNER JOIN,
--                           GROUP BY, COUNT, ROUND, AVG, STDDEV_SAMP, DROP ... IF EXISTS,
--                           CREATE POLICY ... USING, GRANT
--   [นอกสไลด์] auth.uid(), EXISTS (subquery) ใน policy, REVOKE ... FROM, View แบบไม่ใส่
--              security_invoker (ชุด C) — ติดป้ายไว้ที่จุดนั้น
-- ============================================================

-- ------------------------------------------------------------
-- ล้างของเดิมก่อนสร้างใหม่ (View ไม่เก็บข้อมูล จึงรันซ้ำได้)
-- ------------------------------------------------------------
DROP VIEW IF EXISTS v_chat_attachment_stats;
DROP VIEW IF EXISTS v_chat_message_types;
DROP VIEW IF EXISTS v_chat_report_reason;
DROP VIEW IF EXISTS v_chat_report_status;
DROP VIEW IF EXISTS v_chat_post_likes;
DROP VIEW IF EXISTS v_chat_user_posts;
DROP VIEW IF EXISTS v_pending_post_reports;
DROP VIEW IF EXISTS v_report_reason;
DROP VIEW IF EXISTS v_report_status;
DROP VIEW IF EXISTS v_attachment_stats;
DROP VIEW IF EXISTS v_message_type_stats;
DROP VIEW IF EXISTS v_post_like_count;
DROP VIEW IF EXISTS v_user_post_count;
DROP VIEW IF EXISTS v_comment_detail;
DROP VIEW IF EXISTS v_post_detail;


-- ============================================================
-- ชุด A : Views ทั่วไป
-- security_invoker = true : View ตรวจสิทธิ์ตามผู้เรียก ทำให้ RLS ของตารางต้นทางมีผลกับ View ด้วย
--   (เช่น ผู้ใช้เห็นสถิติแชทเฉพาะห้องที่ตัวเองเป็นสมาชิก)
-- ============================================================

-- A1 โพสต์พร้อมชื่อผู้เขียน (INNER JOIN 2 ตาราง)
CREATE VIEW v_post_detail
WITH (security_invoker = true) AS
SELECT p.post_id,
       p.user_id,
       u.username AS author,
       p.content,
       p.created_at,
       p.updated_at
FROM post AS p
INNER JOIN users AS u ON p.user_id = u.user_id;

-- A2 คอมเมนต์พร้อมผู้คอมเมนต์ เจ้าของโพสต์ และเนื้อหาโพสต์ (INNER JOIN 4 ตาราง ที่มา: Q1)
CREATE VIEW v_comment_detail
WITH (security_invoker = true) AS
SELECT c.comment_id,
       c.post_id,
       c.user_id      AS commenter_id,
       cu.username    AS commenter,
       p.user_id      AS post_owner_id,
       pu.username    AS post_owner,
       p.content      AS post_content,
       c.content      AS comment_content,
       c.created_at
FROM comment AS c
INNER JOIN post  AS p  ON c.post_id = p.post_id
INNER JOIN users AS cu ON c.user_id = cu.user_id
INNER JOIN users AS pu ON p.user_id = pu.user_id;

-- A3 จำนวนโพสต์ต่อผู้ใช้ (GROUP BY 2 คอลัมน์ ที่มา: Q10)
CREATE VIEW v_user_post_count
WITH (security_invoker = true) AS
SELECT u.user_id,
       u.username,
       COUNT(*) AS total_posts
FROM users AS u
INNER JOIN post AS p ON u.user_id = p.user_id
GROUP BY u.user_id, u.username;

-- A4 จำนวนถูกใจต่อโพสต์ (INNER JOIN 3 ตาราง + GROUP BY ที่มา: Q7)
CREATE VIEW v_post_like_count
WITH (security_invoker = true) AS
SELECT p.post_id,
       u.username AS author,
       p.content,
       COUNT(*)   AS total_likes
FROM post AS p
INNER JOIN post_like AS pl ON p.post_id = pl.post_id
INNER JOIN users     AS u  ON p.user_id = u.user_id
GROUP BY p.post_id, u.username, p.content;

-- A5 ข้อความแยกประเภทห้องและประเภทข้อความ (ที่มา: Q9)
--    ผู้ใช้เห็นเฉพาะข้อความในห้องของตัวเอง ตาม RLS
CREATE VIEW v_message_type_stats
WITH (security_invoker = true) AS
SELECT cv.conversation_type,
       m.message_type,
       COUNT(*) AS total_messages
FROM message AS m
INNER JOIN conversation AS cv ON m.conversation_id = cv.conversation_id
GROUP BY cv.conversation_type, m.message_type;

-- A6 สถิติขนาดไฟล์แนบแยกชนิดไฟล์ (ที่มา: Q13)
CREATE VIEW v_attachment_stats
WITH (security_invoker = true) AS
SELECT file_type,
       COUNT(*)                         AS total_files,
       ROUND(AVG(file_size), 2)         AS avg_bytes,
       ROUND(STDDEV_SAMP(file_size), 2) AS stddev_bytes
FROM attachment
GROUP BY file_type;


-- ============================================================
-- ชุด B : Views ของ Moderator (Dashboard รายงาน)
-- ผู้ใช้ทั่วไปเรียกได้ แต่เห็นเฉพาะรายงานของตัวเอง (ตาม report_select)
-- admin / moderator เห็นรายงานทั้งหมด เพราะ policy ด้านล่าง
-- ============================================================

-- [นอกสไลด์] auth.uid() และ EXISTS (subquery) ใน policy
--   อ่านว่า: "ผู้ที่ล็อกอินอยู่มี role เป็น admin หรือ moderator ในตาราง users หรือไม่"
DROP POLICY IF EXISTS report_select_staff ON report;
CREATE POLICY report_select_staff ON report FOR SELECT TO authenticated
    USING (EXISTS (SELECT 1 FROM users u
                   WHERE u.auth_id = auth.uid()
                     AND u.role IN ('admin', 'moderator')));

-- B1 จำนวนรายงานแยกสถานะ (ที่มา: Q8 แบบ GROUP BY ไม่ใช้ CASE WHEN)
CREATE VIEW v_report_status
WITH (security_invoker = true) AS
SELECT status,
       COUNT(*) AS total_reports
FROM report
GROUP BY status;

-- B2 จำนวนรายงานแยกเหตุผล (ที่มา: Q11)
CREATE VIEW v_report_reason
WITH (security_invoker = true) AS
SELECT reason,
       COUNT(*) AS total_reports
FROM report
GROUP BY reason;

-- B3 รายงานโพสต์ที่รอตรวจสอบ (INNER JOIN 4 ตาราง ที่มา: Q2)
CREATE VIEW v_pending_post_reports
WITH (security_invoker = true) AS
SELECT r.report_id,
       ru.username AS reported_by,
       pu.username AS post_owner,
       p.content   AS post_content,
       r.reason,
       r.created_at
FROM report AS r
INNER JOIN users AS ru ON r.reported_by = ru.user_id
INNER JOIN post  AS p  ON r.post_id = p.post_id
INNER JOIN users AS pu ON p.user_id = pu.user_id
WHERE r.status = 'pending';


-- ============================================================
-- ชุด C : Views สำหรับ Chat LLM  (สถิติอย่างเดียว)
-- ข้อกำหนด: ไม่มีเนื้อหาข้อความ ไม่มีอีเมล มีเฉพาะตัวเลขสรุปและ username
-- [นอกสไลด์] ชุดนี้ไม่ใส่ security_invoker (เป็นค่าปกติของ PostgreSQL) = View รันด้วยสิทธิ์เจ้าของ
--   จึงสรุปสถิติทั้งระบบได้ (ไม่ติด RLS ที่เห็นแค่ห้องตัวเอง) ความปลอดภัยมาจาก
--   REVOKE ด้านล่าง: ผู้ใช้เว็บ (anon / authenticated) เรียกชุดนี้ไม่ได้
--   Role chat_reader (ข้อ 34) จะได้รับ GRANT SELECT เฉพาะชุดนี้
-- ============================================================

CREATE VIEW v_chat_user_posts AS
SELECT u.user_id,
       u.username,
       COUNT(*) AS total_posts
FROM users AS u
INNER JOIN post AS p ON u.user_id = p.user_id
GROUP BY u.user_id, u.username;

CREATE VIEW v_chat_post_likes AS
SELECT p.post_id,
       u.username AS author,
       COUNT(*)   AS total_likes
FROM post AS p
INNER JOIN post_like AS pl ON p.post_id = pl.post_id
INNER JOIN users     AS u  ON p.user_id = u.user_id
GROUP BY p.post_id, u.username;

CREATE VIEW v_chat_report_status AS
SELECT status,
       COUNT(*) AS total_reports
FROM report
GROUP BY status;

CREATE VIEW v_chat_report_reason AS
SELECT reason,
       COUNT(*) AS total_reports
FROM report
GROUP BY reason;

CREATE VIEW v_chat_message_types AS
SELECT cv.conversation_type,
       m.message_type,
       COUNT(*) AS total_messages
FROM message AS m
INNER JOIN conversation AS cv ON m.conversation_id = cv.conversation_id
GROUP BY cv.conversation_type, m.message_type;

CREATE VIEW v_chat_attachment_stats AS
SELECT file_type,
       COUNT(*)                         AS total_files,
       ROUND(AVG(file_size), 2)         AS avg_bytes,
       ROUND(STDDEV_SAMP(file_size), 2) AS stddev_bytes
FROM attachment
GROUP BY file_type;


-- ============================================================
-- สิทธิ์การเรียกใช้ View
-- [นอกสไลด์] REVOKE ... FROM : ถอนสิทธิ์ (ใช้คู่กับ GRANT ที่อยู่ในสไลด์)
-- ============================================================

-- ชุด A และ B : ผู้ที่ล็อกอินเรียกได้ คนที่ยังไม่ล็อกอิน (anon) เรียกไม่ได้
REVOKE ALL ON v_post_detail, v_comment_detail, v_user_post_count, v_post_like_count,
              v_message_type_stats, v_attachment_stats,
              v_report_status, v_report_reason, v_pending_post_reports
    FROM PUBLIC, anon;
GRANT SELECT ON v_post_detail, v_comment_detail, v_user_post_count, v_post_like_count,
                v_message_type_stats, v_attachment_stats,
                v_report_status, v_report_reason, v_pending_post_reports
    TO authenticated;

-- ชุด C : ผู้ใช้เว็บเรียกไม่ได้เลย (ปล่อยให้ chat_reader ที่จะสร้างในข้อ 34 เรียกเท่านั้น)
REVOKE ALL ON v_chat_user_posts, v_chat_post_likes, v_chat_report_status,
              v_chat_report_reason, v_chat_message_types, v_chat_attachment_stats
    FROM PUBLIC, anon, authenticated;

-- คืนสิทธิ์ให้ chat_reader ทุกครั้งที่รันไฟล์นี้ซ้ำ (DROP VIEW ด้านบนล้างสิทธิ์เดิมทิ้ง)
-- ถ้ายังไม่มี role (ฐานข้อมูลใหม่ที่ยังไม่รัน 04_chat_reader.sql) ให้ข้าม เพราะ 04 จะ GRANT ให้เอง
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chat_reader') THEN
    GRANT SELECT ON v_chat_user_posts, v_chat_post_likes, v_chat_report_status,
                    v_chat_report_reason, v_chat_message_types, v_chat_attachment_stats
        TO chat_reader;
  END IF;
END $$;