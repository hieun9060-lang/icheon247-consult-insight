import Link from 'next/link';
import { SessionUser, can, ROLE_LABEL } from '../lib/server/auth';
export function Nav({ u }: { u: SessionUser }) {
  const L = (href: string, label: string) => <Link href={href}>{label}</Link>;
  return (
    <nav className="side">
      <div className="brand">상담 인사이트</div>
      <div className="team">{u.teamName} · 내부용</div>
      <div className="grp">현황</div>
      {L('/dashboard', '대시보드')}
      {L('/cumulative', '누적 현황')}
      {L('/recruit', '모집 인원 현황')}
      {L('/insights', '인사이트 분석')}
      <div className="grp">보고·회의</div>
      {can(u.role, 'view_evidence') && L('/report', '보고서')}
      {can(u.role, 'meeting') && L('/meeting', '상담팀 회의·응대 가이드')}
      <div className="grp">데이터</div>
      {can(u.role, 'upload') && L('/upload', '상담 자료 업로드')}
      {can(u.role, 'view_customers') && L('/customers', '고객·상태 이력')}
      {can(u.role, 'manage_team') && L('/settings', '설정·권한·삭제')}
      {can(u.role, 'manage_team') && L('/audit', '감사 로그')}
      <div className="foot">
        {u.name} ({ROLE_LABEL[u.role]})<br />
        <Link href="/password" style={{ padding: 0 }}>비밀번호 변경</Link>
        <form action="/api/auth/logout" method="post"><button type="submit">로그아웃</button></form>
      </div>
    </nav>
  );
}
