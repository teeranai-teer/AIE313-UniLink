-- ============================================================
-- AIE313 Mini Project : UniLink + UniMessager
-- analysis_queries.sql  —  SQL สำหรับการวิเคราะห์ข้อมูล (PostgreSQL / Supabase)
--
-- 4 กลุ่ม กลุ่มละ 4 คำสั่ง รวม 16 คำสั่ง  (รันทีละคำสั่งใน SQL Editor ได้เลย)
--   กลุ่ม 1  Select Join Tables              Q1  - Q4
--   กลุ่ม 2  Aggregate Functions             Q5  - Q8
--   กลุ่ม 3  Grouping Functions              Q9  - Q12
--   กลุ่ม 4  Statistical / Mathematical      Q13 - Q16
--
-- ที่มาของฟังก์ชัน
--   อยู่ในสไลด์ (บทที่ 9) : INNER JOIN ... ON, AS, WHERE, ORDER BY, COUNT, COUNT(DISTINCT),
--                           SUM, AVG, MIN, MAX, GROUP BY, HAVING, ROUND,
--                           VAR_POP, VAR_SAMP, STDDEV_POP, STDDEV_SAMP
--   [นอกสไลด์] มี 2 คำสั่งเท่านั้น (เพราะโจทย์บังคับ และสไลด์ไม่มีไวยากรณ์นี้)
--     Q8  : CASE WHEN        (โจทย์ระบุ "Aggregate ร่วมกับ CASE WHEN อย่างน้อย 1 คำสั่ง")
--     Q12 : SUM(...) OVER (ORDER BY ...)  Window Function
--                            (โจทย์ระบุ "Function เช่น SUM() MAX,MIN (... ORDER BY ...)")
--
-- ข้อมูลที่ใช้ : ข้อมูลจำลองจาก 02_seed.sql (ผลลัพธ์ขึ้นกับข้อมูลชุดนี้)
-- ============================================================


-- ============================================================
-- กลุ่ม 1 : Select Join Tables   (INNER JOIN)
-- ============================================================

-- Q1 [INNER JOIN 4 ตาราง : comment, post, users x2]
-- คำถาม: คอมเมนต์ตั้งแต่วันที่ 7 พ.ย. 2026 เป็นต้นมา ใครคอมเมนต์ ในโพสต์ของใคร และโพสต์พูดถึงอะไร
SELECT c.comment_id,
       cu.username     AS commenter,
       pu.username     AS post_owner,
       p.content       AS post_content,
       c.content       AS comment_content,
       c.created_at
FROM comment AS c
INNER JOIN post  AS p  ON c.post_id = p.post_id
INNER JOIN users AS cu ON c.user_id = cu.user_id
INNER JOIN users AS pu ON p.user_id = pu.user_id
WHERE c.created_at >= '2026-11-07'
ORDER BY c.created_at DESC;

-- Q2 [INNER JOIN 4 ตาราง : report, users x2, post]
-- คำถาม: โพสต์ที่ถูกรายงานและยังรอตรวจสอบ (pending) ใครรายงาน โพสต์ของใคร เพราะเหตุผลใด
--        (ใช้โดย Moderator เพื่อจัดลำดับงาน)
SELECT r.report_id,
       ru.username  AS reported_by,
       pu.username  AS post_owner,
       p.content    AS post_content,
       r.reason,
       r.created_at
FROM report AS r
INNER JOIN users AS ru ON r.reported_by = ru.user_id
INNER JOIN post  AS p  ON r.post_id = p.post_id
INNER JOIN users AS pu ON p.user_id = pu.user_id
WHERE r.status = 'pending'
ORDER BY r.created_at;

-- Q3 [INNER JOIN 3 ตาราง : conversation, conversation_member, users]
-- คำถาม: กลุ่มสนทนาแต่ละกลุ่ม ใครเป็นแอดมินของกลุ่ม
SELECT cv.conversation_id,
       cv.conversation_name,
       u.username,
       cm.role AS role_in_group
FROM conversation AS cv
INNER JOIN conversation_member AS cm ON cv.conversation_id = cm.conversation_id
INNER JOIN users AS u ON cm.user_id = u.user_id
WHERE cv.conversation_type = 'group'
  AND cm.role = 'admin'
ORDER BY cv.conversation_id, u.username;

-- Q4 [INNER JOIN 4 ตาราง : attachment, message, users, conversation]
-- คำถาม: ไฟล์ที่ถูกแนบในแชทแต่ละไฟล์ ใครส่ง ส่งในห้องประเภทไหน และขนาดเท่าใด
--        (เฉพาะไฟล์ใหญ่กว่า 2,000,000 ไบต์)
SELECT a.attachment_id,
       a.file_name,
       a.file_size,
       u.username          AS sender,
       cv.conversation_type,
       m.sent_at
FROM attachment AS a
INNER JOIN message      AS m  ON a.message_id = m.message_id
INNER JOIN users        AS u  ON m.sender_id = u.user_id
INNER JOIN conversation AS cv ON m.conversation_id = cv.conversation_id
WHERE a.file_size > 2000000
ORDER BY a.file_size DESC;


-- ============================================================
-- กลุ่ม 2 : Aggregate Functions
--   ครบทุกฟังก์ชัน: COUNT(*) Q5 | COUNT(DISTINCT) Q5,Q7 | SUM Q6 | AVG Q6 | MIN Q5,Q6 | MAX Q5,Q6
--   Aggregate + JOIN : Q7   |   Aggregate + CASE WHEN : Q8
-- ============================================================

-- Q5 [COUNT(*), COUNT(DISTINCT), MIN, MAX]
-- คำถาม: ภาพรวมของโพสต์ทั้งระบบ มีกี่โพสต์ มีผู้ใช้กี่คนที่เคยโพสต์ โพสต์แรกและล่าสุดเมื่อไร
SELECT COUNT(*)                 AS total_posts,
       COUNT(DISTINCT user_id)  AS distinct_authors,
       MIN(created_at)          AS first_post_at,
       MAX(created_at)          AS latest_post_at
FROM post;

-- Q6 [SUM, AVG, MIN, MAX]
-- คำถาม: ไฟล์แนบในระบบแชทใช้พื้นที่รวมเท่าไร ขนาดเฉลี่ยต่อไฟล์ ไฟล์เล็กสุดและใหญ่สุดเท่าไร
SELECT SUM(file_size)            AS total_bytes,
       ROUND(AVG(file_size), 2)  AS avg_bytes,
       MIN(file_size)            AS min_bytes,
       MAX(file_size)            AS max_bytes
FROM attachment;

-- Q7 [Aggregate + INNER JOIN 2 ตาราง ร่วมกับ COUNT(DISTINCT)]
-- คำถาม: โพสต์ของผู้ใช้ทั่วไป (role = 'user') ได้รับถูกใจรวมกี่ครั้ง จากผู้กดกี่คน และกี่โพสต์ที่ได้รับ
SELECT COUNT(*)                 AS total_likes,
       COUNT(DISTINCT pl.user_id) AS distinct_likers,
       COUNT(DISTINCT pl.post_id) AS posts_liked
FROM post_like AS pl
INNER JOIN post  AS p ON pl.post_id = p.post_id
INNER JOIN users AS u ON p.user_id = u.user_id
WHERE u.role = 'user';

-- Q8 [Aggregate + CASE WHEN]   *** นอกสไลด์ : CASE WHEN ***
-- CASE WHEN = เงื่อนไขแบบ "ถ้า...ให้ค่า...ไม่เช่นนั้น..." ใช้ SUM(CASE ...) เพื่อนับแยกประเภทในแถวเดียว
-- คำถาม: รายงานทั้งหมดมีสถานะแต่ละแบบอย่างละกี่รายการ (แสดงในแถวเดียวสำหรับ Dashboard ของ Moderator)
SELECT COUNT(*) AS total_reports,
       SUM(CASE WHEN status = 'pending'   THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN status = 'reviewing' THEN 1 ELSE 0 END) AS reviewing,
       SUM(CASE WHEN status = 'resolved'  THEN 1 ELSE 0 END) AS resolved,
       SUM(CASE WHEN status = 'dismissed' THEN 1 ELSE 0 END) AS dismissed
FROM report;


-- ============================================================
-- กลุ่ม 3 : Grouping Functions
--   GROUP BY หลายคอลัมน์ : Q9, Q10 | HAVING : Q10, Q11 | Function + ORDER BY (Window) : Q12
-- ============================================================

-- Q9 [GROUP BY 2 คอลัมน์ + INNER JOIN]
-- คำถาม: ข้อความในระบบแชท แยกตามประเภทห้อง (private/group) และประเภทข้อความ (text/image/file)
--        ประเภทไหนมีมากที่สุด
SELECT cv.conversation_type,
       m.message_type,
       COUNT(*) AS total_messages
FROM message AS m
INNER JOIN conversation AS cv ON m.conversation_id = cv.conversation_id
GROUP BY cv.conversation_type, m.message_type
ORDER BY total_messages DESC;

-- Q10 [GROUP BY 2 คอลัมน์ + HAVING + INNER JOIN]
-- คำถาม: ผู้ใช้คนไหนโพสต์ตั้งแต่ 3 โพสต์ขึ้นไป (ผู้ใช้ที่ active) พร้อมจำนวนโพสต์ของแต่ละคน
SELECT u.user_id,
       u.username,
       COUNT(*) AS total_posts
FROM users AS u
INNER JOIN post AS p ON u.user_id = p.user_id
GROUP BY u.user_id, u.username
HAVING COUNT(*) >= 3
ORDER BY total_posts DESC, u.user_id;

-- Q11 [GROUP BY + HAVING]
-- คำถาม: เหตุผลการรายงานข้อใดถูกใช้ตั้งแต่ 6 ครั้งขึ้นไป (ปัญหาที่เกิดบ่อยที่ต้องให้ความสำคัญ)
SELECT reason,
       COUNT(*) AS total_reports
FROM report
GROUP BY reason
HAVING COUNT(*) >= 6
ORDER BY total_reports DESC;

-- Q12 [SUM() OVER (ORDER BY ...)]   *** นอกสไลด์ : Window Function (OVER) ***
-- OVER (ORDER BY ...) = คำนวณฟังก์ชันรวมแบบ "สะสมตามลำดับ" โดยไม่ยุบแถว (สไลด์สอนเฉพาะ GROUP BY ที่ยุบแถว)
-- คำถาม: เรียงผู้ใช้ตามจำนวนโพสต์จากมากไปน้อย โพสต์สะสมของ N คนแรกคิดเป็นกี่โพสต์
--        (ดูว่าโพสต์กระจุกอยู่กับผู้ใช้กลุ่มเล็กหรือไม่)
SELECT u.username,
       COUNT(*) AS total_posts,
       SUM(COUNT(*)) OVER (ORDER BY COUNT(*) DESC, u.user_id) AS running_total_posts
FROM users AS u
INNER JOIN post AS p ON u.user_id = p.user_id
GROUP BY u.user_id, u.username
ORDER BY total_posts DESC, u.user_id;


-- ============================================================
-- กลุ่ม 4 : Statistical and Mathematical Functions
--   STDDEV_SAMP, VAR_SAMP, STDDEV_POP, VAR_POP (อยู่ในสไลด์) — ใช้ ROUND ปัดทศนิยม
-- ============================================================

-- Q13 [STDDEV_SAMP, VAR_SAMP + GROUP BY]
-- คำถาม: ไฟล์แนบแต่ละชนิด (file_type) ขนาดกระจายตัวมากน้อยเพียงใด ชนิดไหนขนาดไม่สม่ำเสมอที่สุด
SELECT file_type,
       COUNT(*)                          AS total_files,
       ROUND(AVG(file_size), 2)          AS avg_bytes,
       ROUND(STDDEV_SAMP(file_size), 2)  AS stddev_bytes,
       ROUND(VAR_SAMP(file_size), 2)     AS variance_bytes
FROM attachment
GROUP BY file_type
ORDER BY stddev_bytes DESC;

-- Q14 [VAR_POP, VAR_SAMP, STDDEV_POP, STDDEV_SAMP เทียบกัน]
-- คำถาม: ขนาดไฟล์แนบทั้งระบบ ถ้าคิดแบบประชากร (หารด้วย N) กับแบบตัวอย่าง (หารด้วย n-1) ต่างกันเท่าใด
SELECT COUNT(*)                          AS n,
       ROUND(AVG(file_size), 2)          AS avg_bytes,
       ROUND(VAR_POP(file_size), 2)      AS var_pop,
       ROUND(VAR_SAMP(file_size), 2)     AS var_samp,
       ROUND(STDDEV_POP(file_size), 2)   AS stddev_pop,
       ROUND(STDDEV_SAMP(file_size), 2)  AS stddev_samp
FROM attachment;

-- Q15 [STDDEV_SAMP + INNER JOIN 3 ตาราง + GROUP BY]
-- คำถาม: ไฟล์ที่ส่งในห้องส่วนตัวกับห้องกลุ่ม ขนาดเฉลี่ยและการกระจายตัวแตกต่างกันอย่างไร
SELECT cv.conversation_type,
       COUNT(*)                          AS total_files,
       ROUND(AVG(a.file_size), 2)        AS avg_bytes,
       ROUND(STDDEV_SAMP(a.file_size), 2) AS stddev_bytes
FROM attachment AS a
INNER JOIN message      AS m  ON a.message_id = m.message_id
INNER JOIN conversation AS cv ON m.conversation_id = cv.conversation_id
GROUP BY cv.conversation_type
ORDER BY cv.conversation_type;

-- Q16 [VAR_SAMP + STDDEV_SAMP + HAVING + INNER JOIN]
-- คำถาม: เทียบไฟล์ที่ส่งเป็นภาพ (image) กับเป็นไฟล์เอกสาร (file) ประเภทใดขนาดแปรปรวนมากกว่า
--        (HAVING กรองเฉพาะประเภทที่มีไฟล์ตั้งแต่ 5 ไฟล์ขึ้นไป เพื่อให้ค่าสถิติมีความหมาย
--         ข้อมูลชุดนี้ทั้งสองประเภทผ่านเกณฑ์ จึงแสดงครบ)
SELECT m.message_type,
       COUNT(*)                           AS total_files,
       ROUND(AVG(a.file_size), 2)         AS avg_bytes,
       ROUND(STDDEV_SAMP(a.file_size), 2) AS stddev_bytes,
       ROUND(VAR_SAMP(a.file_size), 2)    AS variance_bytes
FROM attachment AS a
INNER JOIN message AS m ON a.message_id = m.message_id
GROUP BY m.message_type
HAVING COUNT(*) >= 5
ORDER BY stddev_bytes DESC;
