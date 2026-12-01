BEGIN;

ALTER TABLE public.users
  ADD COLUMN profile_private boolean NOT NULL DEFAULT false,
  ADD COLUMN student_status text NOT NULL DEFAULT 'pending'
    CHECK (student_status IN ('pending', 'verified', 'rejected'));
GRANT UPDATE (profile_private) ON public.users TO authenticated;

CREATE FUNCTION public.require_bumail_signup() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.email IS NULL OR lower(NEW.email) !~ '^[^@[:space:]]+@bumail[.]net$' THEN
    RAISE EXCEPTION 'Student email must use @bumail.net' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER require_bumail_signup BEFORE INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.require_bumail_signup();

CREATE FUNCTION public.reset_student_status_on_email_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.users SET student_status = 'pending' WHERE auth_id = NEW.id;
  RETURN NEW;
END;
$$;
CREATE TRIGGER reset_student_status_on_email_change AFTER UPDATE OF email ON auth.users
FOR EACH ROW WHEN (OLD.email IS DISTINCT FROM NEW.email)
EXECUTE FUNCTION public.reset_student_status_on_email_change();

CREATE FUNCTION public.pending_student_accounts()
RETURNS TABLE (user_id integer, first_name varchar, last_name varchar, email text, email_confirmed boolean)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '' AS $$
  SELECT u.user_id, u.first_name, u.last_name, a.email::text, a.email_confirmed_at IS NOT NULL
  FROM public.users u JOIN auth.users a ON a.id = u.auth_id
  WHERE u.student_status = 'pending' AND lower(a.email) ~ '^[^@[:space:]]+@bumail[.]net$'
    AND EXISTS (SELECT 1 FROM public.users actor WHERE actor.auth_id = auth.uid() AND actor.role = 'admin')
  ORDER BY u.created_at, u.user_id
$$;

CREATE FUNCTION public.staff_set_student_status(student_key integer, decision text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor integer;
BEGIN
  SELECT user_id INTO actor FROM public.users WHERE auth_id = auth.uid() AND role = 'admin' FOR SHARE;
  IF actor IS NULL THEN RAISE EXCEPTION 'เฉพาะ Admin เท่านั้น' USING ERRCODE = '42501'; END IF;
  IF decision IS NULL OR decision NOT IN ('verified', 'rejected') THEN RAISE EXCEPTION 'สถานะไม่ถูกต้อง'; END IF;
  UPDATE public.users u SET student_status = decision
  FROM auth.users a
  WHERE u.user_id = student_key AND u.auth_id = a.id AND u.student_status = 'pending'
    AND (decision = 'rejected' OR (a.email_confirmed_at IS NOT NULL
      AND lower(a.email) ~ '^[^@[:space:]]+@bumail[.]net$'));
  IF NOT FOUND THEN RAISE EXCEPTION 'ยืนยันไม่ได้ บัญชีต้องมีอีเมลมหาวิทยาลัยที่ยืนยันแล้วและยังรอตรวจ'; END IF;
  INSERT INTO public.audit_log (user_id, action, target_type, target_id)
    VALUES (actor, 'student_' || decision, 'user', student_key);
END;
$$;

CREATE FUNCTION public.can_view_profile_content(profile_key integer) RETURNS boolean
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.users owner_row
    JOIN public.users viewer ON viewer.auth_id = auth.uid()
    WHERE owner_row.user_id = profile_key AND (
      NOT owner_row.profile_private OR viewer.user_id = profile_key OR viewer.role IN ('admin', 'moderator')
      OR EXISTS (SELECT 1 FROM public.friendship f WHERE f.status = 'accepted' AND
        ((f.user_id = viewer.user_id AND f.friend_id = profile_key)
          OR (f.user_id = profile_key AND f.friend_id = viewer.user_id)))
    )
  )
$$;
CREATE POLICY post_profile_visibility ON public.post AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.can_view_profile_content(user_id));
CREATE POLICY photo_profile_visibility ON public.photo AS RESTRICTIVE FOR SELECT TO authenticated
  USING (CASE WHEN post_id IS NULL THEN public.can_view_profile_content(user_id)
              ELSE EXISTS (SELECT 1 FROM public.post p WHERE p.post_id = photo.post_id) END);
CREATE POLICY like_post_visibility ON public.post_like AS RESTRICTIVE FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.post p WHERE p.post_id = post_like.post_id));

CREATE FUNCTION public.staff_delete_post(post_key integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor integer; actor_role text;
BEGIN
  SELECT user_id, role INTO actor, actor_role FROM public.users
    WHERE auth_id = auth.uid() AND role IN ('moderator', 'admin') FOR SHARE;
  IF actor IS NULL THEN RAISE EXCEPTION 'ไม่มีสิทธิ์ลบโพสต์นี้' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.post p WHERE p.post_id = post_key AND
    (actor_role = 'admin' OR p.moderation_hidden_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.report r WHERE r.post_id = p.post_id));
  IF NOT FOUND THEN RAISE EXCEPTION 'ไม่พบโพสต์ที่ผู้ดูแลจัดการได้'; END IF;
  INSERT INTO public.audit_log (user_id, action, target_type, target_id)
    VALUES (actor, 'post_deleted_permanently', 'post', post_key);
END;
$$;

ALTER TABLE public.conversation_member
  ADD COLUMN nickname text CHECK (char_length(nickname) <= 32),
  ADD COLUMN pinned boolean NOT NULL DEFAULT false,
  ADD COLUMN muted boolean NOT NULL DEFAULT false;
ALTER TABLE public.conversation ADD COLUMN closed_at timestamptz;
CREATE POLICY conversation_open ON public.conversation AS RESTRICTIVE FOR SELECT TO authenticated
  USING (closed_at IS NULL);
CREATE OR REPLACE FUNCTION public.is_conversation_creator(cid integer) RETURNS boolean
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.conversation c JOIN public.users u ON u.user_id = c.created_by
    WHERE c.conversation_id = cid AND c.closed_at IS NULL AND u.auth_id = auth.uid())
$$;
-- The existing member SELECT policy exposes each user's own row only.
CREATE FUNCTION public.save_conversation_preferences(room_key integer, chat_nickname text, chat_pinned boolean, chat_muted boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.conversation_member SET nickname = btrim(coalesce(chat_nickname, '')), pinned = chat_pinned, muted = chat_muted
  WHERE conversation_id = room_key AND user_id = (SELECT user_id FROM public.users WHERE auth_id = auth.uid());
  IF NOT FOUND THEN RAISE EXCEPTION 'คุณไม่ได้เป็นสมาชิกห้องนี้' USING ERRCODE = '42501'; END IF;
END;
$$;

CREATE FUNCTION public.group_members(room_key integer)
RETURNS TABLE (user_id integer, username varchar, first_name varchar, last_name varchar, is_leader boolean)
LANGUAGE sql SECURITY DEFINER STABLE SET search_path = '' AS $$
  SELECT u.user_id, u.username, u.first_name, u.last_name, c.created_by = u.user_id
  FROM public.conversation c JOIN public.conversation_member cm USING (conversation_id)
  JOIN public.users u ON u.user_id = cm.user_id
  WHERE c.conversation_id = room_key AND c.conversation_type = 'group'
    AND EXISTS (SELECT 1 FROM public.conversation_member mine JOIN public.users me ON me.user_id = mine.user_id
      WHERE mine.conversation_id = room_key AND me.auth_id = auth.uid())
  ORDER BY c.created_by = u.user_id DESC, cm.joined_at, u.user_id
$$;

CREATE FUNCTION public.rename_group(room_key integer, new_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new_name IS NULL OR char_length(btrim(new_name)) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'ชื่อกลุ่มต้องมี 1 ถึง 100 ตัวอักษร';
  END IF;
  UPDATE public.conversation c SET conversation_name = btrim(new_name), updated_at = timezone('UTC', now())
  WHERE c.conversation_id = room_key AND c.conversation_type = 'group'
    AND EXISTS (SELECT 1 FROM public.conversation_member cm JOIN public.users u ON u.user_id = cm.user_id
      WHERE cm.conversation_id = c.conversation_id AND cm.user_id = c.created_by AND u.auth_id = auth.uid());
  IF NOT FOUND THEN RAISE EXCEPTION 'เฉพาะหัวหน้ากลุ่มเท่านั้น' USING ERRCODE = '42501'; END IF;
END;
$$;

CREATE FUNCTION public.leave_group(room_key integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor integer; leader integer; successor integer;
BEGIN
  SELECT user_id INTO actor FROM public.users WHERE auth_id = auth.uid();
  SELECT created_by INTO leader FROM public.conversation
    WHERE conversation_id = room_key AND conversation_type = 'group' FOR UPDATE;
  DELETE FROM public.conversation_member WHERE conversation_id = room_key AND user_id = actor AND leader IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'คุณไม่ได้เป็นสมาชิกกลุ่มนี้' USING ERRCODE = '42501'; END IF;
  IF leader = actor THEN
    SELECT user_id INTO successor FROM public.conversation_member
      WHERE conversation_id = room_key ORDER BY joined_at, user_id LIMIT 1;
    IF successor IS NOT NULL THEN
      UPDATE public.conversation SET created_by = successor, updated_at = timezone('UTC', now())
        WHERE conversation_id = room_key;
      UPDATE public.conversation_member SET role = 'admin' WHERE conversation_id = room_key AND user_id = successor;
    ELSE
      UPDATE public.conversation SET closed_at = now() WHERE conversation_id = room_key;
    END IF;
  END IF;
END;
$$;

CREATE FUNCTION public.edit_chat_message(message_key integer, new_content text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF new_content IS NULL OR btrim(new_content) = '' THEN RAISE EXCEPTION 'กรุณากรอกข้อความ'; END IF;
  UPDATE public.message m SET content = btrim(new_content), edited_at = timezone('UTC', now())
  WHERE m.message_id = message_key AND m.deleted_at IS NULL AND m.message_type = 'text'
    AND EXISTS (SELECT 1 FROM public.conversation_member cm JOIN public.users u ON u.user_id = cm.user_id
      WHERE cm.conversation_id = m.conversation_id AND cm.user_id = m.sender_id AND u.auth_id = auth.uid());
  IF NOT FOUND THEN RAISE EXCEPTION 'แก้ไขข้อความนี้ไม่ได้' USING ERRCODE = '42501'; END IF;
END;
$$;
REVOKE UPDATE ON public.message FROM PUBLIC, anon, authenticated;
GRANT UPDATE (deleted_at) ON public.message TO authenticated;

REVOKE ALL ON FUNCTION public.require_bumail_signup(), public.reset_student_status_on_email_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pending_student_accounts(), public.staff_set_student_status(integer,text), public.can_view_profile_content(integer),
  public.staff_delete_post(integer), public.save_conversation_preferences(integer,text,boolean,boolean),
  public.group_members(integer), public.rename_group(integer,text), public.leave_group(integer),
  public.edit_chat_message(integer,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pending_student_accounts(), public.staff_set_student_status(integer,text), public.can_view_profile_content(integer),
  public.staff_delete_post(integer), public.save_conversation_preferences(integer,text,boolean,boolean),
  public.group_members(integer), public.rename_group(integer,text), public.leave_group(integer),
  public.edit_chat_message(integer,text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
