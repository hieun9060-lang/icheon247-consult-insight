// 매일 실행(cron 등): 보존기간 지난 데이터 삭제
import { DatabaseSync } from 'node:sqlite'; import path from 'node:path';
const db = new DatabaseSync(process.env.DATABASE_FILE || path.join(process.cwd(), 'data', 'consult.db'));
db.exec('PRAGMA foreign_keys = ON');
const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
for (const t of db.prepare('SELECT id, retention_days FROM teams').all() as { id: number; retention_days: number }[]) {
  const cutoff = new Date(Date.parse(today) - t.retention_days * 86400000).toISOString().slice(0, 10);
  const old = db.prepare('SELECT id, dnc FROM customers WHERE team_id = ? AND COALESCE(last_activity_date, first_inquiry_date, substr(updated_at,1,10)) < ?').all(t.id, cutoff) as { id: number; dnc: number }[];
  for (const c of old) {
    if (c.dnc) { db.prepare('DELETE FROM activities WHERE customer_id = ?').run(c.id); db.prepare("UPDATE customers SET track='', gender='', school_type='', channel='', first_counselor='', assignee='' WHERE id = ?").run(c.id); }
    else db.prepare('DELETE FROM customers WHERE id = ?').run(c.id);
  }
  db.prepare('INSERT INTO audit (team_id, action, detail) VALUES (?,?,?)').run(t.id, 'purge_cron', JSON.stringify({ cutoff, n: old.length }));
  console.log(`팀 #${t.id}: ${cutoff} 이전 ${old.length}명 처리`);
}
db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
