import 'server-only';
import { db, audit, requireSecret, now, Db, Row, Param } from './db';
import { FieldKey, PII_FIELDS, fieldLabel } from '../engine/fields';
import { normalizeRow, NormRecord, ActType } from '../engine/normalize';
import { pseudoId, hmac } from '../engine/pii';
import { addDays, todayKST, BASE_SEASON, seasonOf } from '../engine/dates';
import type { Ctx, Cust, Act } from '../engine/analyze';
import { DEFAULT_COMPETITORS } from '../engine/lexicon';

// 상태 우선순위: 날짜가 같으면 더 진행된 상태를 현재 상태로
const RANK: Record<string, number> = { note: 0, inquiry: 0, other: 0, no_answer: 1, hold: 2, visit_booked: 3, visited: 4, applied: 5, registered: 6, refunded: 7, dnc: 9 };

export interface ImportReport {
  uploadId: number; rowsRead: number; rowsSkipped: number;
  customersNew: number; customersUpdated: number; duplicateRowsMerged: number;
  activitiesInserted: number; activitiesDuplicate: number;
  statusChanges: number; dncBlocked: number; dncNew: number;
  piiColumnsDropped: string[]; ignoredColumns: number; maskedInText: number;
  warnings: { row: number; msg: string }[];
  verification: { ok: boolean; checks: { name: string; expected: number; actual: number; ok: boolean }[] };
  /** 모집반 */
  programId?: number | null; programMovesIn?: number; programMovesBack?: number; activitiesAdopted?: number;
  /** 개강일 기준 자동 나누기: 반별 고객 수(반을 못 정한 고객은 '반 미지정') */
  autoSplit?: Record<string, number>; seasonSplit?: Record<string, number>; seasonMoved?: number;
}

export function normalizeAll(rows: string[][], mapping: FieldKey[], ref: string) {
  const secret = requireSecret('HMAC_SECRET');
  const recs: NormRecord[] = []; let skipped = 0;
  rows.forEach((r, i) => { const n = normalizeRow(r, mapping, i, { secret, ref }); if (n) recs.push(n); else skipped++; });
  return { recs, skipped };
}

const n = (v: unknown) => Number(v ?? 0);

export async function importRows(teamId: number, userId: number, rows: string[][], mapping: FieldKey[], ref: string, source: string, programId: number | null = null, season: number = BASE_SEASON,
  /** 개강일 기준 자동 나누기: 고객(행)마다 반을 정한다. 이 파일의 상담 기록도 모두 그 반으로 본다(이동으로 기록하지 않음) */
  auto?: { programFor?: (r: NormRecord, season: number) => number | null; seasonFor?: (r: NormRecord) => number; names: Map<number, string> }): Promise<ImportReport> {
  const { recs, skipped } = normalizeAll(rows, mapping, ref);
  const secret = requireSecret('HMAC_SECRET');
  return (await db()).tx(async d => {
    const uploadId = await d.insert('INSERT INTO uploads (team_id, user_id, source, row_count, ref_date, mapping_json, program_id, season, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
      teamId, userId, source, rows.length, ref, JSON.stringify(mapping), programId, season, now());
    const rep: ImportReport = {
      uploadId, rowsRead: rows.length, rowsSkipped: skipped, customersNew: 0, customersUpdated: 0, duplicateRowsMerged: 0,
      activitiesInserted: 0, activitiesDuplicate: 0, statusChanges: 0, dncBlocked: 0, dncNew: 0,
      piiColumnsDropped: [...new Set(mapping.filter(m => PII_FIELDS.has(m)).map(fieldLabel))],
      ignoredColumns: mapping.filter(m => m === 'ignore').length, maskedInText: 0, warnings: [],
      verification: { ok: true, checks: [] }, programId, programMovesIn: 0, programMovesBack: 0,
    };
    // 왕복 횟수를 줄이려고 팀의 식별 해시·기존 활동 해시를 한 번에 읽는다
    const ident = new Map((await d.all<{ ident_hash: string; customer_id: number }>('SELECT ident_hash, customer_id FROM identifiers WHERE team_id = ?', teamId)).map(r => [r.ident_hash, n(r.customer_id)]));
    const dupHashes: string[] = [];
    const seasonHits = new Map<number, number>();
    const retag = new Map<number, string[]>(), reown = new Map<number, string[]>();
    const progAuto = !!auto?.programFor, seasonAuto = !!auto?.seasonFor;
    if (progAuto) rep.autoSplit = {};
    if (seasonAuto) rep.seasonSplit = {};
    // 같은 학생의 다른 모집 연도 식별 키(모집 연도 자동 나누기에서, 예전에 다른 연도로 올린 고객을 찾아 옮길 때 사용)
    const keyFor = (k: string, s: number) => (s === BASE_SEASON ? k : `${k}:S${s}`);
    const otherSeasons = (s: number) => [BASE_SEASON, BASE_SEASON - 1, BASE_SEASON - 2, BASE_SEASON - 3, BASE_SEASON + 1, BASE_SEASON + 2].filter(x => x !== s);
    // 기록 지문 → 고객. 지문은 고객마다 따로 만든다(같은 날 '등록'처럼 문구가 같은 다른 학생의 기록이 하나로 합쳐지지 않게).
    // 예전 방식(고객 구분 없는 지문)으로 저장된 기록은 같은 고객일 때만 같은 기록으로 본다.
    const knownActs = new Map((await d.all<{ hash: string; c: number }>('SELECT hash, customer_id AS c FROM activities WHERE team_id = ?', teamId)).map(r => [r.hash, n(r.c)] as [string, number]));
    const actSecret = secret;
    const touched = new Set<number>(), seenThisUpload = new Set<number>();
    const pendingActs: Param[][] = [];
    const pendingIdents: Param[][] = [];

    for (const r of recs) {
      rep.maskedInText += r.masked;
      r.warnings.forEach(w => rep.warnings.push({ row: r.rowIndex + 1, msg: w }));
      let cid: number | undefined;
      const rs = auto?.seasonFor ? auto.seasonFor(r) : season;
      if (seasonAuto) rep.seasonSplit![String(rs)] = (rep.seasonSplit![String(rs)] ?? 0) + 1;
      const pid = auto?.programFor ? auto.programFor(r, rs) : programId;
      if (progAuto) { const k = (seasonAuto ? `${rs} 모집 · ` : '') + (pid ? auto!.names.get(pid) ?? String(pid) : '반 미지정'); rep.autoSplit![k] = (rep.autoSplit![k] ?? 0) + 1; }
      // 모집 연도가 다르면 같은 학생이라도 다른 고객으로 본다(2028 모집은 예전 방식 그대로라 기존 자료와 이어짐)
      const baseKeys = r.identKeys;
      r.identKeys = baseKeys.map(k => keyFor(k, rs));
      for (const k of r.identKeys) { cid = ident.get(k); if (cid) break; }
      // 예전 방식(보호자 번호만)으로 저장된 같은 학생 — 이번 파일에서 이미 다른 학생(형제 등)이 차지했으면 새 고객
      if (!cid) for (const k of r.legacyKeys ?? []) { const c = ident.get(keyFor(k, rs)); if (c && !seenThisUpload.has(c)) { cid = c; break; } }
      // 모집 연도 자동 나누기: 예전에 다른 모집 연도로 잘못 올라간 같은 고객이면 이 연도로 옮긴다(기록 중복 방지)
      if (!cid && seasonAuto) {
        for (const os of otherSeasons(rs)) {
          for (const k of baseKeys) { const c = ident.get(keyFor(k, os)); if (c && !seenThisUpload.has(c)) { cid = c; break; } }
          if (cid) {
            await d.run('UPDATE customers SET season = ? WHERE id = ? AND team_id = ?', rs, cid, teamId);
            for (const k of baseKeys) {
              const from = keyFor(k, os), to = keyFor(k, rs);
              if (ident.get(from) === cid && !ident.has(to)) { await d.run('UPDATE identifiers SET ident_hash = ? WHERE team_id = ? AND ident_hash = ?', to, teamId, from); ident.delete(from); ident.set(to, cid); }
            }
            rep.seasonMoved = (rep.seasonMoved ?? 0) + 1;
            break;
          }
        }
      }
      if (!cid) {
        const pseudo = pseudoId(hmac(secret, `${teamId}:${r.identKeys[0]}`));
        cid = await d.insert(`INSERT INTO customers (team_id, pseudo, course, track, gender, school_type, grade, channel, first_counselor, assignee, first_inquiry_date, first_inquiry_estimated, created_upload, program_id, first_program_id, season, updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, teamId, pseudo, r.course, r.track, r.gender, r.schoolType, r.grade, r.channel, r.firstCounselor, r.assignee,
          r.firstInquiryDate, r.firstInquiryEstimated ? 1 : 0, uploadId, pid, pid, rs, now());
        if (r.firstInquiryDate) seasonHits.set(seasonOf(r.firstInquiryDate), (seasonHits.get(seasonOf(r.firstInquiryDate)) ?? 0) + 1);
        rep.customersNew++;
      } else {
        if (seenThisUpload.has(cid)) rep.duplicateRowsMerged++; else if (!touched.has(cid)) rep.customersUpdated++;
        // 빈 값만 채움(기존 값은 덮어쓰지 않음). 최초 문의일은 확정값·더 이른 날짜 우선
        const cur = (await d.get<Row>('SELECT first_inquiry_date, first_inquiry_estimated FROM customers WHERE id = ? AND team_id = ?', cid, teamId))!;
        const curD = cur.first_inquiry_date as string | null, curEst = !!n(cur.first_inquiry_estimated);
        const better = !!r.firstInquiryDate && (!curD || (!r.firstInquiryEstimated && curEst) || (r.firstInquiryEstimated === curEst && r.firstInquiryDate < curD));
        await d.run(`UPDATE customers SET track = COALESCE(NULLIF(track,''), ?), gender = COALESCE(NULLIF(gender,''), ?), school_type = COALESCE(NULLIF(school_type,''), ?),
          channel = COALESCE(NULLIF(channel,''), ?), first_counselor = COALESCE(NULLIF(first_counselor,''), ?), assignee = COALESCE(NULLIF(?, ''), assignee), course = COALESCE(NULLIF(?, ''), course),
          first_inquiry_date = ?, first_inquiry_estimated = ? WHERE id = ? AND team_id = ?`,
          r.track, r.gender, r.schoolType, r.channel, r.firstCounselor, r.assignee, r.course,
          better ? r.firstInquiryDate : curD, better ? (r.firstInquiryEstimated ? 1 : 0) : (curEst ? 1 : 0), cid, teamId);
      }
      // 모집반: 고객 행이 지금 들어 있는 시트의 반이 '현재 반'. 다른 반 시트에서 옮겨 왔으면 이동 이력을 남긴다.
      if (progAuto) {
        if (pid) await d.run('UPDATE customers SET program_id = ?, first_program_id = ? WHERE id = ?', pid, pid, cid);
      } else if (programId && !seenThisUpload.has(cid)) {
        const pc = (await d.get<Row>('SELECT program_id, first_program_id FROM customers WHERE id = ?', cid))!;
        const from = pc.program_id == null ? null : n(pc.program_id);
        if (from && from !== programId) {
          const back = await d.get<Row>('SELECT id FROM program_moves WHERE team_id = ? AND customer_id = ? AND from_program = ? AND to_program = ?', teamId, cid, programId, from);
          await d.run('INSERT INTO program_moves (team_id, customer_id, from_program, to_program, at_date, upload_id, created_at) VALUES (?,?,?,?,?,?,?)', teamId, cid, from, programId, ref, uploadId, now());
          rep.programMovesIn!++;
          if (back) { rep.programMovesBack!++; rep.warnings.push({ row: r.rowIndex + 1, msg: '이전에 다른 반으로 옮겨 간 고객이 이 반 시트에 다시 있습니다 — 두 반 시트에 같은 행이 복사돼 있는지 확인하세요' }); }
        }
        await d.run('UPDATE customers SET program_id = ?, first_program_id = COALESCE(first_program_id, ?) WHERE id = ?', programId, programId, cid);
      }
      // 원본에서 다시 찾을 수 있도록 '업로드 번호 + 데이터 행 번호'만 남긴다(개인정보 아님)
      // 한 번의 UPDATE 로(원격 DB 왕복 줄이기)
      {
        const sets = ['last_upload_id = ?', 'last_row = ?']; const ps: Param[] = [uploadId, r.rowIndex + 1];
        // 재컨택 예정일: 파일에 값이 있으면 최신 파일 기준으로 갱신(칸을 비우면 예정 해제)
        if (mapping.includes('recontact_1') || mapping.includes('recontact_2') || mapping.includes('recontact_3')) {
          sets.push('recontact1 = COALESCE(?, recontact1)', 'recontact2 = COALESCE(?, recontact2)', 'recontact3 = COALESCE(?, recontact3)'); ps.push(r.recontactRounds[0], r.recontactRounds[1], r.recontactRounds[2]);
        }
        if (mapping.includes('register_type')) { sets.push("reg_type = COALESCE(NULLIF(?, ''), reg_type)"); ps.push(r.registerType); }
        if (mapping.includes('recontact_round')) { sets.push("recontact_kind = COALESCE(NULLIF(?, ''), recontact_kind)"); ps.push(r.recontactKind); }
        if (mapping.includes('recontact_date')) { sets.push('next_contact_date = CASE WHEN dnc = 1 THEN NULL ELSE ? END'); ps.push(r.recontactDate); }
        // 입소·퇴소: 파일이 기준(칸을 비우면 해제)
        if (mapping.includes('admit_date')) { sets.push('admit_date = ?'); ps.push(r.admitDate); }
        if (mapping.some(m => m.startsWith('exit'))) { sets.push('exits_json = ?'); ps.push(r.exits.length ? JSON.stringify(r.exits) : null); }
        await d.run(`UPDATE customers SET ${sets.join(', ')} WHERE id = ?`, ...ps, cid);
      }
      for (const k of r.identKeys) if (!ident.has(k)) { ident.set(k, cid); pendingIdents.push([teamId, k, cid]); }
      seenThisUpload.add(cid); touched.add(cid);

      for (const a of r.activities) {
        const nh = hmac(actSecret, `c${cid}|${a.hash}`);
        const stored = knownActs.has(nh) ? nh : knownActs.get(a.hash) === cid || (seasonAuto && knownActs.has(a.hash)) ? a.hash : null;
        if (stored) { rep.activitiesDuplicate++; dupHashes.push(stored); if (progAuto && pid) (retag.get(pid) ?? retag.set(pid, []).get(pid)!).push(stored); if (seasonAuto) (reown.get(cid) ?? reown.set(cid, []).get(cid)!).push(stored); continue; }
        knownActs.set(nh, cid); rep.activitiesInserted++;
        pendingActs.push([teamId, cid, uploadId, a.date, a.dateInferred ? 1 : 0, a.future ? 1 : 0, a.staff, a.type, a.source, a.text, JSON.stringify(a.segments), nh, progAuto ? pid : null]);
      }
      await flush(d, pendingIdents, pendingActs, 150);
      await applyStatus(d, teamId, cid, r.statusType, r.statusRaw, r.statusDate, `upload:${uploadId}`, rep);
      const dncAct = r.activities.find(a => a.type === 'dnc');
      if (dncAct) await applyStatus(d, teamId, cid, 'dnc', '재컨택 금지(상담 이력)', dncAct.date, `upload:${uploadId}`, rep);
    }
    await flush(d, pendingIdents, pendingActs, 0);
    // 모집반 기능 이전에(반 지정 없이) 올린 같은 상담 기록은 이번 반으로 넘겨받는다 — 기존 자료를 지우지 않고 반별로 나눌 수 있게
    // 자동 나누기: 이미 있던 같은 상담 기록도 이번에 정한 반으로 바꾼다(문의·등록 모두 그 반)
    // 모집 연도 자동 나누기: 이 파일의 행이 기준 — 이미 있던 같은 상담 기록은 이번 행의 고객(모집 연도)으로 옮긴다
    for (const [cid, hs] of reown) for (let i = 0; i < hs.length; i += 400) {
      const b = hs.slice(i, i + 400);
      const olds = await d.all<{ c: number }>(`SELECT DISTINCT customer_id AS c FROM activities WHERE team_id = ? AND customer_id <> ? AND hash IN (${b.map(() => '?').join(',')})`, teamId, cid, ...b);
      olds.forEach(o => touched.add(n(o.c)));
      await d.run(`UPDATE activities SET customer_id = ? WHERE team_id = ? AND hash IN (${b.map(() => '?').join(',')})`, cid, teamId, ...b);
    }
    for (const [pid, hs] of retag) for (let i = 0; i < hs.length; i += 400) {
      const b = hs.slice(i, i + 400);
      await d.run(`UPDATE activities SET program_id = ? WHERE team_id = ? AND hash IN (${b.map(() => '?').join(',')})`, pid, teamId, ...b);
    }
    if (programId && dupHashes.length) {
      for (let i = 0; i < dupHashes.length; i += 400) {
        const b = dupHashes.slice(i, i + 400);
        const r = await d.run(`UPDATE activities SET program_id = ? WHERE team_id = ? AND program_id IS NULL AND hash IN (${b.map(() => '?').join(',')})
          AND upload_id IN (SELECT id FROM uploads WHERE team_id = ? AND program_id IS NULL)`, programId, teamId, ...b, teamId);
        rep.activitiesAdopted = (rep.activitiesAdopted ?? 0) + r;
      }
    }
    await refreshDatesMany(d, teamId, [...touched]);
    // 상담일 대부분이 고른 모집 연도 밖이면 알림(예: 전년도 파일을 올해로 올린 경우)
    const totalHits = [...seasonHits.values()].reduce((a, b) => a + b, 0), inSeason = seasonHits.get(season) ?? 0;
    if (!seasonAuto && totalHits >= 5 && inSeason / totalHits < 0.5) {
      const top = [...seasonHits.entries()].sort((a, b) => b[1] - a[1])[0];
      rep.warnings.unshift({ row: 0, msg: `새 고객 ${totalHits}명 중 ${inSeason}명만 ${season} 모집 기간(${season - 2}.11~${season - 1}.10) 상담일입니다. 가장 많은 것은 ${top[0]} 모집(${top[1]}명) — 모집 연도를 잘못 고르지 않았는지 확인하세요` });
    }

    const actual = n((await d.get<Row>('SELECT COUNT(*) AS n FROM activities WHERE team_id = ? AND upload_id = ?', teamId, uploadId))!.n);
    const custTotal = n((await d.get<Row>('SELECT COUNT(*) AS n FROM customers WHERE team_id = ?', teamId))!.n);
    const custWithIdent = n((await d.get<Row>('SELECT COUNT(DISTINCT customer_id) AS n FROM identifiers WHERE team_id = ?', teamId))!.n);
    const badDates = n((await d.get<Row>(`SELECT COUNT(*) AS n FROM customers c WHERE c.team_id = ? AND c.last_activity_date IS NOT NULL
      AND c.last_activity_date <> (SELECT MAX(a.date) FROM activities a WHERE a.customer_id = c.id AND a.date IS NOT NULL)`, teamId))!.n);
    rep.verification.checks = [
      { name: '이번 업로드로 저장된 활동 수 = 신규 활동 수', expected: rep.activitiesInserted, actual, ok: rep.activitiesInserted === actual },
      { name: '모든 고객이 식별 해시를 가짐', expected: custTotal, actual: custWithIdent, ok: custTotal === custWithIdent },
      { name: '최근 활동일 = 활동 최댓값 (불일치 건수)', expected: 0, actual: badDates, ok: badDates === 0 },
      { name: '읽은 행 = 처리 행 + 건너뛴 행', expected: rows.length, actual: recs.length + skipped, ok: rows.length === recs.length + skipped },
    ];
    rep.verification.ok = rep.verification.checks.every(c => c.ok);
    await d.run('UPDATE uploads SET report_json = ? WHERE id = ?', JSON.stringify({ ...rep, warnings: rep.warnings.slice(0, 200) }), uploadId);
    await audit(teamId, userId, 'upload', { uploadId, rows: rows.length, new: rep.customersNew, updated: rep.customersUpdated }, d);
    return rep;
  });
}

async function flush(d: Db, idents: Param[][], acts: Param[][], min: number) {
  if (idents.length && idents.length >= min) {
    const b = idents.splice(0);
    await d.run(`INSERT INTO identifiers (team_id, ident_hash, customer_id) VALUES ${b.map(() => '(?,?,?)').join(',')} ON CONFLICT DO NOTHING`, ...b.flat());
  }
  while (acts.length && acts.length >= Math.max(min, 1)) {
    const b = acts.splice(0, 200);
    await d.run(`INSERT INTO activities (team_id, customer_id, upload_id, date, date_inferred, future, staff, type, source, text, segments_json, hash, program_id)
      VALUES ${b.map(() => '(?,?,?,?,?,?,?,?,?,?,?,?,?)').join(',')} ON CONFLICT DO NOTHING`, ...b.flat());
  }
}

/** 상태 변경 + 이력. 연락금지(dnc) 고객은 업로드로 상태가 풀리지 않는다 */
export async function applyStatus(d: Db, teamId: number, cid: number, type: ActType, raw: string, date: string | null, by: string,
  rep?: Pick<ImportReport, 'statusChanges' | 'dncBlocked' | 'dncNew'>, reason?: string) {
  if (!raw && type === 'note') return;
  const c = await d.get<Row>('SELECT current_status, current_status_raw, status_date, dnc FROM customers WHERE id = ? AND team_id = ?', cid, teamId);
  if (!c) throw new Error('고객 없음');
  const from = String(c.current_status);
  const hist = (to: string, blocked: number, why: string | null) =>
    d.run('INSERT INTO status_history (team_id, customer_id, from_status, to_status, raw, at_date, changed_by, reason, blocked, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      teamId, cid, from, to, raw, date, by, why, blocked, now());
  if (n(c.dnc) && type !== 'dnc') {
    if (raw && raw !== c.current_status_raw) { await hist(type, 1, '재컨택 금지 고객 — 자동 변경 차단'); if (rep) rep.dncBlocked++; }
    return;
  }
  if (type === 'dnc') {
    if (!n(c.dnc)) {
      await d.run('UPDATE customers SET dnc = 1, next_contact_date = NULL, dnc_since = ?, current_status = ?, current_status_raw = ?, status_date = ?, updated_at = ? WHERE id = ?', date ?? todayKST(), 'dnc', raw || '재컨택 금지', date, now(), cid);
      await hist('dnc', 0, reason ?? null);
      if (rep) { rep.dncNew++; rep.statusChanges++; }
    }
    return;
  }
  const curDate = (c.status_date as string | null) ?? '';
  const newer = !curDate || (date ?? '') > curDate || ((date ?? '') === curDate && (RANK[type] ?? 0) >= (RANK[from] ?? 0));
  if (by.startsWith('upload:') && !newer) return;
  if (from === type && c.current_status_raw === raw) return;
  await d.run('UPDATE customers SET current_status = ?, current_status_raw = ?, status_date = COALESCE(?, status_date), updated_at = ? WHERE id = ?', type, raw, date, now(), cid);
  await hist(type, 0, reason ?? null);
  if (rep) rep.statusChanges++;
}

export async function setStatusManual(teamId: number, cid: number, userId: number, type: ActType, raw: string, reason: string) {
  return (await db()).tx(async d => {
    await applyStatus(d, teamId, cid, type, raw, todayKST(), `user:${userId}`, undefined, reason || undefined);
    await audit(teamId, userId, 'status_change', { cid, raw }, d);
  });
}

export async function clearDnc(teamId: number, cid: number, userId: number, reason: string) {
  if (!reason || reason.trim().length < 5) throw new Error('해제 사유(5자 이상)를 입력하세요');
  return (await db()).tx(async d => {
    const c = await d.get<Row>('SELECT dnc FROM customers WHERE id = ? AND team_id = ?', cid, teamId);
    if (!c || !n(c.dnc)) throw new Error('재컨택 금지 상태가 아닙니다');
    await d.run("UPDATE customers SET dnc = 0, current_status = 'note', current_status_raw = '재컨택금지 해제', updated_at = ? WHERE id = ?", now(), cid);
    await d.run('INSERT INTO status_history (team_id, customer_id, from_status, to_status, raw, at_date, changed_by, reason, blocked, created_at) VALUES (?,?,?,?,?,?,?,?,0,?)',
      teamId, cid, 'dnc', 'note', '재컨택금지 해제', todayKST(), `user:${userId}`, reason, now());
    await audit(teamId, userId, 'dnc_clear', { cid, reason }, d);
  });
}

/** 여러 고객의 최근 활동일·(비어 있으면) 최초 문의일을 한 번에(400명씩) */
async function refreshDatesMany(d: Db, teamId: number, ids: number[]) {
  for (let i = 0; i < ids.length; i += 400) {
    const b = ids.slice(i, i + 400), q = b.map(() => '?').join(',');
    await d.run(`UPDATE customers SET last_activity_date = (SELECT MAX(a.date) FROM activities a WHERE a.team_id = customers.team_id AND a.customer_id = customers.id AND a.date IS NOT NULL) WHERE team_id = ? AND id IN (${q})`, teamId, ...b);
    await d.run(`UPDATE customers SET first_inquiry_estimated = 1, first_inquiry_date = (SELECT MIN(a.date) FROM activities a WHERE a.team_id = customers.team_id AND a.customer_id = customers.id AND a.date IS NOT NULL) WHERE team_id = ? AND first_inquiry_date IS NULL AND id IN (${q})`, teamId, ...b);
  }
}
async function refreshDates(d: Db, teamId: number, cid: number) {
  const r = (await d.get<{ mn: string | null; mx: string | null }>('SELECT MIN(date) AS mn, MAX(date) AS mx FROM activities WHERE team_id = ? AND customer_id = ? AND date IS NOT NULL', teamId, cid))!;
  await d.run('UPDATE customers SET last_activity_date = ? WHERE id = ?', r.mx ?? null, cid);
  await d.run('UPDATE customers SET first_inquiry_date = ?, first_inquiry_estimated = 1 WHERE id = ? AND first_inquiry_date IS NULL', r.mn ?? null, cid);
}

export async function loadCtx(teamId: number): Promise<Ctx> {
  const d = await db();
  const customers: Cust[] = (await d.all<Row>('SELECT * FROM customers WHERE team_id = ?', teamId)).map(r => ({
    id: n(r.id), pseudo: String(r.pseudo), channel: String(r.channel ?? ''), track: String(r.track ?? ''), gender: String(r.gender ?? ''),
    schoolType: String(r.school_type ?? ''), firstInquiryDate: (r.first_inquiry_date as string) ?? null, firstInquiryEstimated: !!n(r.first_inquiry_estimated),
    lastActivityDate: (r.last_activity_date as string) ?? null, currentStatus: r.current_status as ActType, currentStatusRaw: String(r.current_status_raw ?? ''), dnc: !!n(r.dnc),
    nextContactDate: (r.next_contact_date as string) ?? null,
    course: String(r.course ?? ''), recontactKind: String(r.recontact_kind ?? ''), regType: String(r.reg_type ?? ''),
    recontactRounds: [r.recontact1, r.recontact2, r.recontact3].map(v => (v as string) ?? null),
    programId: r.program_id == null ? null : n(r.program_id), firstProgramId: r.first_program_id == null ? null : n(r.first_program_id),
    season: r.season == null ? BASE_SEASON : n(r.season),
    admitDate: (r.admit_date as string) ?? null, exits: r.exits_json ? JSON.parse(String(r.exits_json)) : [],
  }));
  // 상담 기록의 반 = 그 기록이 처음 올라온 업로드의 반(행을 다른 반 시트로 옮겨도 바뀌지 않음)
  const activities: Act[] = (await d.all<Row>('SELECT a.customer_id, a.date, a.type, a.staff, a.source, a.text, a.segments_json, COALESCE(a.program_id, u.program_id) AS program_id FROM activities a LEFT JOIN uploads u ON u.id = a.upload_id WHERE a.team_id = ?', teamId)).map(r => ({
    customerId: n(r.customer_id), date: (r.date as string) ?? null, type: r.type as ActType, staff: String(r.staff ?? ''), source: String(r.source),
    text: String(r.text ?? ''), segments: JSON.parse(String(r.segments_json ?? '[]')), programId: r.program_id == null ? null : n(r.program_id),
  }));
  const moves = (await d.all<Row>('SELECT customer_id, from_program, to_program, at_date FROM program_moves WHERE team_id = ? ORDER BY id', teamId)).map(r => ({
    customerId: n(r.customer_id), from: r.from_program == null ? null : n(r.from_program), to: n(r.to_program), date: (r.at_date as string) ?? null }));
  const t = await d.get<Row>('SELECT competitors_json FROM teams WHERE id = ?', teamId);
  return { customers, activities, moves, competitors: t?.competitors_json ? JSON.parse(String(t.competitors_json)) : DEFAULT_COMPETITORS };
}

/** 업로드 1건 삭제: 해당 업로드로 생긴 활동 삭제, 활동이 남지 않은 고객 삭제(연락금지 고객은 보호 목록 유지) */
export async function deleteUpload(teamId: number, uploadId: number, userId: number) {
  return (await db()).tx(async d => {
    if (!await d.get('SELECT id FROM uploads WHERE id = ? AND team_id = ?', uploadId, teamId)) throw new Error('업로드를 찾을 수 없습니다');
    const affected = (await d.all<Row>('SELECT DISTINCT customer_id FROM activities WHERE team_id = ? AND upload_id = ?', teamId, uploadId)).map(r => n(r.customer_id));
    // 이 업로드로 생긴 반 이동은 되돌린다(고객이 아직 그 반에 있을 때만)
    for (const m of await d.all<Row>('SELECT customer_id, from_program, to_program FROM program_moves WHERE team_id = ? AND upload_id = ? ORDER BY id DESC', teamId, uploadId))
      await d.run('UPDATE customers SET program_id = ? WHERE id = ? AND team_id = ? AND program_id = ?', m.from_program == null ? null : n(m.from_program), n(m.customer_id), teamId, n(m.to_program));
    await d.run('DELETE FROM program_moves WHERE team_id = ? AND upload_id = ?', teamId, uploadId);
    const acts = await d.run('DELETE FROM activities WHERE team_id = ? AND upload_id = ?', teamId, uploadId);
    let removed = 0;
    for (const cid of affected) {
      const left = n((await d.get<Row>('SELECT COUNT(*) AS n FROM activities WHERE customer_id = ?', cid))!.n);
      const c = (await d.get<Row>('SELECT dnc FROM customers WHERE id = ?', cid))!;
      if (!left && !n(c.dnc)) { await d.run('DELETE FROM customers WHERE id = ? AND team_id = ?', cid, teamId); removed++; }
      else await refreshDates(d, teamId, cid);
    }
    await d.run('UPDATE customers SET created_upload = NULL WHERE team_id = ? AND created_upload = ?', teamId, uploadId);
    await d.run('DELETE FROM uploads WHERE id = ? AND team_id = ?', uploadId, teamId);
    removed += await removeOrphans(d, teamId);
    await audit(teamId, userId, 'delete_upload', { uploadId, acts, removed }, d);
    return { activitiesDeleted: acts, customersDeleted: removed };
  });
}

/** 보존기간 경과 데이터 삭제. 연락금지 고객은 해시·표시만 남기고 상담 본문·속성은 삭제 */
/** 상담 기록이 하나도 없고, 남아 있는 업로드에서 온 것도 아닌 고객 삭제(재컨택 금지 고객은 보호 목록으로 유지) */
async function removeOrphans(d: Db, teamId: number) {
  return d.run(`DELETE FROM customers WHERE team_id = ? AND dnc = 0
    AND NOT EXISTS (SELECT 1 FROM activities a WHERE a.customer_id = customers.id)
    AND (last_upload_id IS NULL OR last_upload_id NOT IN (SELECT id FROM uploads WHERE team_id = ?))`, teamId, teamId);
}

export async function purgeExpired(teamId: number, today = todayKST(), userId: number | null = null) {
  return (await db()).tx(async d => {
    const t = (await d.get<Row>('SELECT retention_days FROM teams WHERE id = ?', teamId))!;
    const cutoff = addDays(today, -n(t.retention_days));
    // 올해·전년·2년 전 모집 연도 자료는 3개년 비교에 쓰이므로 보존기간이 지나도 지우지 않는다
    const keepFrom = seasonOf(today) - 2;
    const old = await d.all<Row>("SELECT id, dnc FROM customers WHERE team_id = ? AND COALESCE(last_activity_date, first_inquiry_date, substr(updated_at,1,10)) < ? AND COALESCE(season, ?) < ?", teamId, cutoff, BASE_SEASON, keepFrom);
    let removed = 0, scrubbed = 0;
    for (const c of old) {
      if (n(c.dnc)) {
        await d.run('DELETE FROM activities WHERE customer_id = ?', n(c.id));
        await d.run("UPDATE customers SET track='', gender='', school_type='', channel='', first_counselor='', assignee='' WHERE id = ?", n(c.id));
        scrubbed++;
      } else { await d.run('DELETE FROM customers WHERE id = ?', n(c.id)); removed++; }
    }
    removed += await removeOrphans(d, teamId);
    await d.run('DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString());
    await audit(teamId, userId, 'purge', { cutoff, removed, scrubbed }, d);
    return { cutoff, customersDeleted: removed, dncKeptScrubbed: scrubbed };
  });
}

export async function purgeAllTeams() {
  const teams = await (await db()).all<Row>('SELECT id FROM teams');
  const out = [];
  for (const t of teams) out.push({ team: n(t.id), ...(await purgeExpired(n(t.id))) });
  return out;
}

export async function deleteAllTeamData(teamId: number, userId: number) {
  return (await db()).tx(async d => {
    for (const t of ['activities', 'status_history', 'identifiers', 'customers', 'uploads', 'guides', 'actions', 'meetings', 'report_notes']) await d.run(`DELETE FROM ${t} WHERE team_id = ?`, teamId);
    await audit(teamId, userId, 'delete_all', undefined, d);
  });
}

export async function statusHistory(teamId: number, cid: number) {
  return (await db()).all<Row>('SELECT from_status, to_status, raw, at_date, changed_by, reason, blocked, created_at FROM status_history WHERE team_id = ? AND customer_id = ? ORDER BY id', teamId, cid);
}

/** 업로드를 모두 지우고 다시 올릴 때: 업로드마다 deleteUpload 와 같게 지운다(재컨택 금지 고객·회의·응대 문구·실행과제는 유지) */
export async function deleteAllUploads(teamId: number, userId: number) {
  const ids = (await (await db()).all<Row>('SELECT id FROM uploads WHERE team_id = ? ORDER BY id DESC', teamId)).map(r => n(r.id));
  for (const id of ids) await deleteUpload(teamId, id, userId);
  return ids.length;
}
