BEGIN;

ALTER TABLE public.comment
  ADD COLUMN parent_comment_id integer,
  ADD CONSTRAINT comment_id_post_unique UNIQUE (comment_id, post_id),
  ADD CONSTRAINT comment_parent_order CHECK (parent_comment_id < comment_id),
  ADD CONSTRAINT comment_same_post_parent FOREIGN KEY (parent_comment_id, post_id)
    REFERENCES public.comment (comment_id, post_id) ON DELETE SET NULL (parent_comment_id);
CREATE INDEX comment_parent_post_idx ON public.comment (parent_comment_id, post_id)
  WHERE parent_comment_id IS NOT NULL;

CREATE OR REPLACE VIEW public.v_comment_detail
WITH (security_invoker = true) AS
SELECT c.comment_id, c.post_id, c.user_id AS commenter_id, cu.username AS commenter,
       p.user_id AS post_owner_id, pu.username AS post_owner, p.content AS post_content,
       c.content AS comment_content, c.created_at, c.parent_comment_id
FROM public.comment c
JOIN public.post p ON p.post_id = c.post_id
JOIN public.users cu ON cu.user_id = c.user_id
JOIN public.users pu ON pu.user_id = p.user_id;

ALTER TABLE public.post ADD COLUMN moderation_hidden_at timestamptz;

-- General Data API writes must leave moderation fields to the staff functions.
REVOKE INSERT, UPDATE ON public.post FROM PUBLIC, anon, authenticated;
GRANT INSERT (user_id, content, created_at, updated_at) ON public.post TO authenticated;
GRANT UPDATE (content, updated_at) ON public.post TO authenticated;
REVOKE INSERT, UPDATE ON public.report FROM PUBLIC, anon, authenticated;
GRANT INSERT (reported_by, post_id, comment_id, message_id, reason) ON public.report TO authenticated;

CREATE POLICY post_visible_or_staff ON public.post AS RESTRICTIVE FOR SELECT TO authenticated
  USING (moderation_hidden_at IS NULL OR EXISTS (
    SELECT 1 FROM public.users WHERE auth_id = (SELECT auth.uid()) AND role IN ('moderator', 'admin')
  ));
CREATE POLICY comment_visible_post ON public.comment AS RESTRICTIVE FOR ALL TO authenticated
  USING (EXISTS (SELECT 1 FROM public.post WHERE post.post_id = comment.post_id AND moderation_hidden_at IS NULL))
  WITH CHECK (EXISTS (SELECT 1 FROM public.post WHERE post.post_id = comment.post_id AND moderation_hidden_at IS NULL));
CREATE POLICY photo_visible_post ON public.photo AS RESTRICTIVE FOR SELECT TO authenticated
  USING (post_id IS NULL OR EXISTS (
    SELECT 1 FROM public.post WHERE post.post_id = photo.post_id AND moderation_hidden_at IS NULL
  ));

-- The feed and profile use this view even for staff. Staff console reads the base table.
CREATE OR REPLACE VIEW public.v_post_detail
WITH (security_invoker = true) AS
SELECT p.post_id, p.user_id, u.username AS author, p.content, p.created_at, p.updated_at
FROM public.post p
JOIN public.users u ON u.user_id = p.user_id
WHERE p.moderation_hidden_at IS NULL;

CREATE POLICY audit_log_admin_select ON public.audit_log FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.users WHERE auth_id = (SELECT auth.uid()) AND role = 'admin'));

CREATE FUNCTION public.staff_set_report_status(report_key integer, previous_status text, next_status text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor integer;
BEGIN
  SELECT user_id INTO actor FROM public.users
  WHERE auth_id = auth.uid() AND role IN ('admin', 'moderator') FOR SHARE;
  IF actor IS NULL THEN
    RAISE EXCEPTION 'เฉพาะผู้ดูแลเท่านั้นที่จัดการรายงานได้' USING ERRCODE = '42501';
  END IF;

  UPDATE public.report SET status = next_status, updated_at = now()
  WHERE report_id = report_key AND status = previous_status
    AND ((status = 'pending' AND next_status = 'reviewing')
      OR (status IN ('pending', 'reviewing') AND next_status IN ('resolved', 'dismissed')));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'สถานะรายงานเปลี่ยนไปแล้ว กรุณาโหลดข้อมูลใหม่';
  END IF;
  INSERT INTO public.audit_log (user_id, action, target_type, target_id)
  VALUES (actor, 'report_' || next_status, 'report', report_key);
END;
$$;

CREATE FUNCTION public.staff_set_post_hidden(post_key integer, hide_post boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor integer;
BEGIN
  SELECT user_id INTO actor FROM public.users
  WHERE auth_id = auth.uid() AND role IN ('admin', 'moderator') FOR SHARE;
  IF actor IS NULL THEN
    RAISE EXCEPTION 'เฉพาะผู้ดูแลเท่านั้นที่จัดการโพสต์ได้' USING ERRCODE = '42501';
  END IF;

  UPDATE public.post p
  SET moderation_hidden_at = CASE WHEN hide_post THEN now() ELSE NULL END
  WHERE p.post_id = post_key AND (p.moderation_hidden_at IS NULL) = hide_post
    AND (NOT hide_post OR EXISTS (SELECT 1 FROM public.report r WHERE r.post_id = p.post_id));
  IF NOT FOUND THEN
    RAISE EXCEPTION 'สถานะโพสต์เปลี่ยนไปแล้ว หรือโพสต์นี้ไม่มีรายงาน';
  END IF;
  INSERT INTO public.audit_log (user_id, action, target_type, target_id)
  VALUES (actor, CASE WHEN hide_post THEN 'post_hidden' ELSE 'post_restored' END, 'post', post_key);
END;
$$;

CREATE FUNCTION public.staff_set_user_role(user_key integer, previous_role text, next_role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor integer;
BEGIN
  SELECT user_id INTO actor FROM public.users WHERE auth_id = auth.uid() AND role = 'admin' FOR SHARE;
  IF actor IS NULL THEN
    RAISE EXCEPTION 'เฉพาะ Admin เท่านั้นที่เปลี่ยนบทบาทได้' USING ERRCODE = '42501';
  END IF;

  UPDATE public.users SET role = next_role, updated_at = now()
  WHERE user_id = user_key AND user_id <> actor AND role = previous_role
    AND role IN ('user', 'moderator') AND next_role IN ('user', 'moderator') AND role <> next_role;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'เปลี่ยนบทบาทบัญชีนี้ไม่ได้ หรือบทบาทเปลี่ยนไปแล้ว';
  END IF;
  INSERT INTO public.audit_log (user_id, action, target_type, target_id)
  VALUES (actor, 'user_role_' || next_role, 'user', user_key);
END;
$$;

REVOKE ALL ON FUNCTION public.staff_set_report_status(integer, text, text),
  public.staff_set_post_hidden(integer, boolean), public.staff_set_user_role(integer, text, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_set_report_status(integer, text, text),
  public.staff_set_post_hidden(integer, boolean), public.staff_set_user_role(integer, text, text)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
