// 첫 관리자 계정 생성: node --experimental-strip-types scripts/seed.ts 팀이름 이메일 이름 비밀번호
import { DatabaseSync } from 'node:sqlite';
import { scryptSync, randomBytes } from 'node:crypto';
import fs from 'node:fs'; import path from 'node:path';
const [team = '이투스247 이천기숙학원 상담팀', email, name = '관리자', pw] = process.argv.slice(2);
if (!email || !pw || pw.length < 10) { console.error('사용법: npm run seed -- "팀이름" admin@example.com 이름 "10자이상비밀번호"'); process.exit(1); }
const file = process.env.DATABASE_FILE || path.join(process.cwd(), 'data', 'consult.db');
fs.mkdirSync(path.dirname(file), { recursive: true });
const db = new DatabaseSync(file);
db.exec(`CREATE TABLE IF NOT EXISTS teams (id INTEGER PRIMARY KEY, name TEXT NOT NULL, retention_days INTEGER NOT NULL DEFAULT 730, allow_external_ai INTEGER NOT NULL DEFAULT 0, competitors_json TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','director','counselor','viewer')), pw_hash TEXT NOT NULL, failed INTEGER NOT NULL DEFAULT 0, locked_until TEXT, active INTEGER NOT NULL DEFAULT 1, must_change_pw INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));`);
const salt = randomBytes(16);
const hash = `scrypt$${salt.toString('base64')}$${scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 }).toString('base64')}`;
const t = db.prepare('SELECT id FROM teams WHERE name = ?').get(team) as { id: number } | undefined;
const teamId = t ? t.id : Number(db.prepare('INSERT INTO teams (name) VALUES (?)').run(team).lastInsertRowid);
db.prepare('INSERT INTO users (team_id, email, name, role, pw_hash) VALUES (?,?,?,?,?)').run(teamId, email.toLowerCase(), name, 'admin', hash);
console.log(`관리자 생성 완료: ${email} (팀 #${teamId})`);
