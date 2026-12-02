-- 07_report_update_staff.sql  —  policy ที่มีอยู่ใน Supabase แต่ยังไม่อยู่ในไฟล์ SQL ใด (ตรวจเมื่อ 2 ธ.ค. 2026)
-- ให้ admin / moderator แก้ report ได้ตรง ๆ (เช่น PATCH สถานะ)
-- หมายเหตุ: หน้า Staff ฉบับใหม่เปลี่ยนสถานะผ่านฟังก์ชัน staff_set_report_status (05_replies_and_moderation.sql)
--           จึงไม่ต้องพึ่ง policy นี้ ถ้าจะปิดช่องแก้ตรง ให้ DROP POLICY report_update_staff ON report;
DROP POLICY IF EXISTS report_update_staff ON report;
CREATE POLICY report_update_staff ON report FOR UPDATE TO authenticated
    USING (EXISTS (SELECT 1 FROM users u
                   WHERE u.auth_id = auth.uid() AND u.role IN ('admin', 'moderator')))
    WITH CHECK (EXISTS (SELECT 1 FROM users u
                        WHERE u.auth_id = auth.uid() AND u.role IN ('admin', 'moderator')));
