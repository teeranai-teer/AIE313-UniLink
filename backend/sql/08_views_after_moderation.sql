-- 08_views_after_moderation.sql
-- ใช้เมื่อ "รัน 03_views.sql ซ้ำ" บน DB ที่รัน 05 ไปแล้ว
-- เหตุผล: 03 ลบแล้วสร้าง v_post_detail / v_comment_detail ใหม่เป็นเวอร์ชันก่อน 05
--         ทำให้ (1) v_comment_detail ไม่มี parent_comment_id -> หน้าเว็บโหลดคอมเมนต์ไม่ได้ (HTTP 400)
--                (2) v_post_detail ไม่กรอง moderation_hidden_at -> โพสต์ที่ถูกซ่อนกลับมาโผล่
-- ลำดับที่ถูกต้อง: ... 03 -> 05 -> 06 -> 07 -> (ถ้ารัน 03 ซ้ำ ให้รันไฟล์นี้ตามหลังทุกครั้ง)
-- ไฟล์นี้รันซ้ำได้ (CREATE OR REPLACE) และเหมือนที่ 05 กำหนดทุกประการ
CREATE OR REPLACE VIEW public.v_comment_detail
WITH (security_invoker = true) AS
SELECT c.comment_id, c.post_id, c.user_id AS commenter_id, cu.username AS commenter,
       p.user_id AS post_owner_id, pu.username AS post_owner, p.content AS post_content,
       c.content AS comment_content, c.created_at, c.parent_comment_id
FROM public.comment c
JOIN public.post p ON p.post_id = c.post_id
JOIN public.users cu ON cu.user_id = c.user_id
JOIN public.users pu ON pu.user_id = p.user_id;

CREATE OR REPLACE VIEW public.v_post_detail
WITH (security_invoker = true) AS
SELECT p.post_id, p.user_id, u.username AS author, p.content, p.created_at, p.updated_at
FROM public.post p
JOIN public.users u ON u.user_id = p.user_id
WHERE p.moderation_hidden_at IS NULL;