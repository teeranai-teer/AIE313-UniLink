# UniLink v1.3 — Source Audit and Development Status

## Files inspected
- `frontend/index.html`, `style.css`, `app.js`, `config.js`
- `backend/sql/01_schema.sql`, `03_views.sql`
- `backend/supabase/functions/chat/index.ts` (role verification code inspected)
- `facebook.zip` inspected as a PHP-based reference project, **not merged** into Supabase architecture.

## Implemented in this iteration
- Existing login/register and feed CRUD retained.
- Facebook-inspired navigation and Matcha Latte design retained.
- People search (first 100 user profiles), friend requests, accept/reject, friends list using existing `users` and `friendship` tables.
- Notifications list and mark-as-read using existing `notification` table.
- My Profile: own posts and profile details.
- Settings: first name, last name, bio update using existing `users` table.
- Existing dashboards and staff AI interface retained; no additional AI data permissions granted.
- No database schema modifications and no new SQL migrations.

## Known limitations / pending verification
- No real Supabase connection test was performed; SQL schema and deployed RLS may differ.
- `friendship_update` policy in `01_schema.sql` allows either party to update a friendship row; the business rule that only recipients can accept requests is not enforced by the existing policy. **Requires approval of a targeted RLS change before production.**
- No server-side search/pagination: user search is limited to first 100 profiles, feed to 50 posts.
- `photo` table exists, but image uploads/storage configuration is not implemented.
- UniMessage conversation UI, attachments, read receipts and chat workflows are not implemented in this frontend. Current `chat` screen is the staff AI Assistant, not UniMessage.
- Moderation actions, ban/suspend, audit log management and AI data permissions remain proposed/pending per Specification v1.2.
- Existing notifications require backend writers/triggers to generate events; this iteration only reads and marks notifications.
- Existing frontend stores session tokens in localStorage; review against production session-security requirements.
- User role authorization must always be enforced by backend/RLS, not merely hidden tabs.
- Frontend code passes `node --check` syntax validation, but no end-to-end tests have been run.

## How to run
1. Run a local static server from `frontend/`: `python -m http.server 8000`.
2. Visit `http://localhost:8000`.
3. Use a Supabase project with the approved schema and RLS already deployed. Do **not** rerun `01_schema.sql` or `02_seed.sql` on a populated database.
4. Test with two real Supabase Auth accounts, create profiles, request/accept friendship, edit profile, and verify notifications and RLS.

## Security note
`frontend/config.js` contains a publishable key (expected to be public), not a service-role key. Never put service-role or Groq secrets into frontend files. Check RLS and server authorization before deployment.
