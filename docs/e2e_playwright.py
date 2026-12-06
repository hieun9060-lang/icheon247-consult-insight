import json, sys, re
from playwright.sync_api import sync_playwright
B='http://localhost:3100'; S='/home/claude/consult-insight/samples/'; OUT='/home/claude/e2e/'
res={}
with sync_playwright() as p:
    br=p.chromium.launch()
    ctx=br.new_context(viewport={'width':1360,'height':900}, accept_downloads=True)
    pg=ctx.new_page()
    errs=[]; pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    def login(page,e,pw):
        page.goto(B+'/login'); page.fill('input[name=email]',e); page.fill('input[name=password]',pw); page.click('button[type=submit]'); page.wait_for_load_state('networkidle')
    login(pg,'admin@test.local','Adminpass123')
    res['after_login']=pg.url
    # upload 1: paste-like TSV file
    def upload(f, shot=None):
        pg.goto(B+'/upload'); pg.fill('input[type=date]','2026-12-06')
        pg.set_input_files('input[type=file]', S+f); pg.click('text=미리보기'); pg.wait_for_selector('text=컬럼 매핑 확인', timeout=20000)
        if shot: pg.screenshot(path=OUT+shot, full_page=True)
        pg.click('text=3. 저장(누적 반영)'); pg.wait_for_selector('text=업로드 결과', timeout=30000)
        t=pg.inner_text('main'); return t
    t1=upload('sample_1_headerless.tsv','01_mapping.png'); pg.screenshot(path=OUT+'02_upload_result.png', full_page=True)
    res['u1']=re.findall(r'(계산 검증 통과|검증 불일치)',t1)
    t2=upload('sample_2_update.xlsx'); res['u2']=re.findall(r'(계산 검증 통과|검증 불일치)',t2)
    t3=upload('sample_3_with_header.csv'); res['u3']=re.findall(r'(계산 검증 통과|검증 불일치)',t3)
    res['u3_block']=re.search(r'상태 변경 / 신규 연락 금지 / 연락 금지 보호로 차단된 변경\s*([\d / ]+)',t3).group(1)
    for path,name in [('/dashboard?week=2026-12-06','03_dashboard.png'),('/cumulative','04_cumulative.png'),('/insights','05_insights.png'),('/report?week=2026-12-06','06_report.png'),('/meeting?week=2026-12-06','07_meeting.png'),('/customers?status=dnc','08_customers_dnc.png'),('/settings','09_settings.png'),('/audit','10_audit.png')]:
        pg.goto(B+path); pg.wait_for_load_state('networkidle'); pg.screenshot(path=OUT+name, full_page=True)
        body=pg.inner_text('main'); res[path]=len(body)
    # DNC detail
    pg.goto(B+'/customers?status=dnc'); pg.click('main table a >> nth=0'); pg.wait_for_load_state('networkidle'); pg.screenshot(path=OUT+'11_dnc_detail.png', full_page=True)
    res['dnc_detail_blocked']= '차단됨' in pg.inner_text('main')
    # guide + action
    pg.goto(B+'/meeting?week=2026-12-06'); pg.fill('form:has(input[name=concept]) textarea[name=answer] >> nth=0','남녀 기숙 동이 완전히 분리되어 있고 출입 통제됩니다. (테스트 답변)'); pg.click('form:has(input[name=concept]) button >> nth=0'); pg.wait_for_load_state('networkidle')
    pg.fill('input[name=title][placeholder="과제"]','개강일정 안내 문자 템플릿 정비'); pg.fill('input[name=owner]','상담일'); pg.get_by_role('button', name='추가', exact=True).click(); pg.wait_for_load_state('networkidle')
    res['guide_saved']='테스트 답변' in pg.content(); res['action_saved']='개강일정 안내 문자 템플릿 정비' in pg.content()
    # exports
    for k in ['report-html','report-md','weekly-csv','cumulative-csv','followups-csv','actions-csv','guides-md']:
        r=pg.request.get(B+f'/api/export?kind={k}&week=2026-12-06'); body=r.text()
        open(OUT+f'export_{k}.'+('html' if 'html' in k else 'md' if 'md' in k else 'csv'),'w').write(body)
        res['export_'+k]=(r.status, len(body), bool(re.search(r'010-0000-\d{4}',body)))
    # role/isolation: other team admin
    c2=br.new_context(); p2=c2.new_page(); login(p2,'other@test.local','Otherpass123')
    p2.goto(B+'/cumulative'); res['other_team_cumulative']=p2.inner_text('main')[:120]
    r=p2.request.get(B+'/api/export?kind=followups-csv'); res['other_team_followups_rows']=len(r.text().strip().splitlines())
    # unauthenticated API
    c3=br.new_context(); r=c3.request.post(B+'/api/upload', multipart={'text':'a\tb'}); res['unauth_upload']=r.status
    r=c3.request.get(B+'/api/export?kind=report-md'); res['unauth_export']=r.status
    res['console_errors']=errs[:5]
    br.close()
print(json.dumps(res,ensure_ascii=False,indent=1))
