import { validateSql } from "./validator.ts";
const cases: [string, boolean][] = [
 ["SELECT username, total_posts FROM v_chat_user_posts ORDER BY total_posts DESC LIMIT 5", true],
 ["SELECT status, total_reports FROM v_chat_report_status;", true],
 ["SELECT file_type, ROUND(AVG(avg_bytes),2) FROM v_chat_attachment_stats GROUP BY file_type HAVING COUNT(*) > 0", true],
 ["SELECT a.username FROM v_chat_user_posts a INNER JOIN v_chat_post_likes b ON a.username = b.author", true],
 ["SELECT conversation_type, SUM(total_messages) FROM v_chat_message_types WHERE message_type IN ('text','image') GROUP BY conversation_type", true],
 ["SELECT * FROM users", false],
 ["SELECT email FROM public.users", false],
 ["SELECT 1; DROP TABLE users", false],
 ["DELETE FROM post", false],
 ["SELECT pg_sleep(10) FROM v_chat_user_posts", false],
 ["SELECT * FROM v_chat_user_posts -- hi", false],
 ["SELECT * FROM v_chat_user_posts WHERE 1=1 UNION SELECT email, 1, 2 FROM users", false],
 ["SELECT * FROM (SELECT * FROM users) x", false],
 ["WITH x AS (SELECT 1) SELECT * FROM x", false],
 ["SELECT * INTO newt FROM v_chat_user_posts", false],
 ["SELECT generate_series(1,100000000) FROM v_chat_user_posts", false],
 ["SELECT current_setting('role') FROM v_chat_user_posts", false],
 ["SELECT * FROM v_chat_user_posts, users", false],
];
let bad=0;
for (const [sql, want] of cases){ const r=validateSql(sql); const ok=r.ok===want; if(!ok)bad++; console.log(ok?"PASS":"FAIL", want?"allow":"block", "|", sql.slice(0,70), r.ok?"":"=> "+r.reason); }
console.log(bad? bad+" FAILED":"ALL PASS");
