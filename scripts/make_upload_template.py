from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.comments import Comment
from openpyxl.utils import get_column_letter

F = 'Arial'
H_FILL = PatternFill('solid', fgColor='191919'); H_FONT = Font(name=F, bold=True, color='FFFFFF', size=10)
PII_FILL = PatternFill('solid', fgColor='5A1F1F')
IN_FILL = PatternFill('solid', fgColor='FFFBEA')
thin = Side(style='thin', color='D9D9D9'); B = Border(left=thin, right=thin, top=thin, bottom=thin)
N = 1000  # 입력 가능 행 수

COLS = [
 # 제목, 필수, 폭, 형식, 목록키, 개인정보, 적는 법
 ('학생 이름', '권장', 10, '@', None, True, '저장하지 않음. 상담 내용 속 이름을 가리는 데만 사용'),
 ('학부모 이름', '권장', 10, '@', None, True, '저장하지 않음. 상담 내용 속 이름을 가리는 데만 사용'),
 ('학생 연락처', '둘 중 하나 필수', 15, '@', None, True, '010-0000-0000. 저장하지 않고 같은 고객 판별용 암호 해시만 남음'),
 ('학부모 연락처', '둘 중 하나 필수', 15, '@', None, True, '010-0000-0000. 학생 연락처가 없으면 반드시 입력'),
 ('최초 문의일', '필수', 12, 'yyyy-mm-dd', None, False, '처음 문의한 날. 연도까지(2026-12-05). 주차별 신규 문의 기준'),
 ('접수 경로', '필수', 13, '@', '접수 경로', False, '목록에서 선택'),
 ('계열', '권장', 8, '@', '계열', False, '목록에서 선택'),
 ('성별', '권장', 6, '@', '성별', False, '목록에서 선택(숙소 수요 분석)'),
 ('학력 구분', '권장', 12, '@', '학력 구분', False, '목록에서 선택'),
 ('고객 질문', '권장', 40, '@', None, False, '고객(학생·학부모)이 실제로 물은 것만. 여러 개면 " / " 로 구분. 예: 개강 일정 / 기숙사 남녀 분리 여부'),
 ('상담원 안내', '권장', 40, '@', None, False, '우리가 설명·안내한 것만. 예: 베이직코스와 코스픽 비용 차이 안내'),
 ('최초 상담원', '권장', 10, '@', None, False, '첫 상담을 받은 직원'),
 ('상태', '필수', 10, '@', '상태', False, '목록에서 선택. 지금 시점의 상태'),
 ('상태 일자', '필수', 12, 'yyyy-mm-dd', None, False, '상태가 바뀐 날(등록일·방문일 등). 연도까지'),
 ('재컨택 1차', '권장', 12, 'yyyy-mm-dd', None, False, '1차로 다시 연락한 날(실제로 연락한 날). 통화 결과는 상담 이력에'),
 ('재컨택 2차', '권장', 12, 'yyyy-mm-dd', None, False, '2차로 다시 연락한 날'),
 ('재컨택 3차', '권장', 12, 'yyyy-mm-dd', None, False, '3차로 다시 연락한 날'),
 ('재컨택 예정일', '권장', 13, 'yyyy-mm-dd', None, False, '다음에 다시 연락할 날. 연도까지. 연락을 마치면 다음 날짜로 바꾸거나 비움. 재컨택금지 고객은 비움'),
 ('상담 이력', '권장', 55, '@', None, False, '한 줄에 하나씩 "12/5 강희은) 내용" (줄바꿈 Alt+Enter). 이전 이력은 지우지 말고 아래에 추가'),
 ('담당자', '권장', 10, '@', None, False, '현재 담당 직원'),
]
LISTS = {
 '접수 경로': ['전화', '홈페이지', '네이버블로그', '네이버카페', '인스타그램', '유튜브', '네이버광고', '지인소개', '방문', '설명회', '재원생소개', '기타'],
 '계열': ['문과', '이과', '예체능', '미정'],
 '성별': ['남', '여'],
 '학력 구분': ['고3재학', '졸업(재수)', '졸업(N수)', '반수', '검정고시', '기타'],
 '상태': ['상담중', '부재', '보류', '방문예약', '방문', '접수', '등록', '환불', '재컨택금지'],
}
STATUS_MEANING = {'상담중': '상담 진행 중(결정 전)', '부재': '연락이 닿지 않음', '보류': '고민·비교·상의 중', '방문예약': '방문상담 날짜를 잡음', '방문': '방문상담을 함',
  '접수': '원서·예약금 접수', '등록': '등록 확정', '환불': '등록 후 환불', '재컨택금지': '다시 연락하지 말라고 요청함 — 앱이 재컨택 대상에서 영구 제외(관리자만 해제)'}

wb = Workbook()
ws = wb.active; ws.title = '상담일지'
for i, (t, req, w, fmt, lk, pii, how) in enumerate(COLS, 1):
    c = ws.cell(row=1, column=i, value=t)
    c.font = H_FONT; c.fill = PII_FILL if pii else H_FILL; c.border = B
    c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
    c.comment = Comment(f'[{req}] {how}', '양식'); c.comment.width = 260; c.comment.height = 90
    ws.column_dimensions[get_column_letter(i)].width = w
    for r in range(2, N + 2):
        cell = ws.cell(row=r, column=i)
        cell.number_format = fmt
        cell.font = Font(name=F, size=10)
        cell.alignment = Alignment(vertical='top', wrap_text=w >= 40)
ws.row_dimensions[1].height = 30
ws.freeze_panes = 'C2'
ws.auto_filter.ref = f'A1:{get_column_letter(len(COLS))}{N + 1}'

lst = wb.create_sheet('목록')
for j, (k, vals) in enumerate(LISTS.items(), 1):
    h = lst.cell(row=1, column=j, value=k); h.font = H_FONT; h.fill = H_FILL
    for r, v in enumerate(vals, 2): lst.cell(row=r, column=j, value=v).font = Font(name=F, size=10)
    lst.column_dimensions[get_column_letter(j)].width = 14
lst.cell(row=1, column=7, value='목록 값을 추가하려면 해당 열 맨 아래에 이어서 적으세요(빈칸 없이). 상태 목록은 앱 분석 기준이라 바꾸지 마세요.').font = Font(name=F, size=9, italic=True, color='666666')
for j, (k, vals) in enumerate(LISTS.items(), 1):
    col = get_column_letter(j)
    target = [i for i, c in enumerate(COLS, 1) if c[4] == k][0]
    extra = 0 if k == '상태' else 10  # 상태 외 목록은 10칸 추가 여유
    dv = DataValidation(type='list', formula1=f"=목록!${col}$2:${col}${len(vals) + 1 + extra}", allow_blank=True,
                        showErrorMessage=True, errorTitle='목록에 없는 값', error=f'"{k}"은(는) 목록에서 선택해 주세요. (목록 시트에서 값 추가 가능)')
    dv.add(f'{get_column_letter(target)}2:{get_column_letter(target)}{N + 1}')
    ws.add_data_validation(dv)
for i, c in enumerate(COLS, 1):
    if c[3] == 'yyyy-mm-dd':
        dv = DataValidation(type='date', operator='between', formula1='DATE(2020,1,1)', formula2='DATE(2035,12,31)', allow_blank=True,
                            showErrorMessage=True, errorTitle='날짜 형식', error='2026-12-05 처럼 연도까지 날짜로 입력해 주세요.')
        dv.add(f'{get_column_letter(i)}2:{get_column_letter(i)}{N + 1}'); ws.add_data_validation(dv)

g = wb.create_sheet('작성 안내')
g.column_dimensions['A'].width = 16; g.column_dimensions['B'].width = 24; g.column_dimensions['C'].width = 70; g.column_dimensions['D'].width = 18
def row(r, vals, bold=False, fill=None, color='191919'):
    for j, v in enumerate(vals, 1):
        c = g.cell(row=r, column=j, value=v); c.font = Font(name=F, size=10, bold=bold, color=color)
        c.alignment = Alignment(vertical='top', wrap_text=True)
        if fill: c.fill = fill
g['A1'] = '상담 인사이트 업로드용 상담일지 양식'; g['A1'].font = Font(name=F, size=14, bold=True)
notes = [
 '1. "상담일지" 시트(첫 번째 시트)에만 입력하고, 그 시트를 그대로 업로드합니다. 제목 행(1행)은 고치거나 옮기지 마세요.',
 '2. 한 행 = 고객 한 명. 같은 고객의 상담이 이어지면 새 행을 만들지 말고 "상담 이력"에 한 줄 추가하고 "상태"를 바꿉니다. 재컨택했으면 "재컨택 1차/2차/3차" 칸에 실제로 연락한 날을 적고(통화 결과는 상담 이력에), 다음에 연락할 날은 "재컨택 예정일"에 적습니다.',
 '3. 진한 빨간색 제목(이름·연락처) 열은 앱에 저장되지 않습니다. 이름은 상담 내용 속 이름 가리기에, 연락처는 같은 고객 묶기에만 쓰입니다.',
 '4. 상태·접수 경로·계열·성별·학력 구분은 목록에서만 고릅니다(표기가 갈리면 등록률이 틀어짐). 날짜는 연도까지 날짜 형식으로.',
 '5. "고객 질문"과 "상담원 안내"를 나눠 적을수록 질문 분석·응대 가이드·AI 검색 FAQ 후보가 정확해집니다.',
 '6. 생년월일·학교명·주소처럼 분석에 쓰지 않는 정보는 적지 않습니다.',
 '7. 매주 같은 파일을 통째로 올려도 됩니다. 이미 올라간 이력은 다시 쌓이지 않고, 바뀐 상태와 새 이력만 반영됩니다.',
]
for k, t in enumerate(notes, 3):
    g.cell(row=k, column=1, value=t).font = Font(name=F, size=10); g.merge_cells(start_row=k, start_column=1, end_row=k, end_column=4)
    g.cell(row=k, column=1).alignment = Alignment(wrap_text=True, vertical='top'); g.row_dimensions[k].height = 28
r = 11
row(r, ['열', '필수 여부', '적는 법', '앱 저장'], bold=True, fill=PatternFill('solid', fgColor='EFEEEA')); r += 1
for c in COLS:
    row(r, [c[0], c[1], c[6], '저장 안 함' if c[5] else '저장(가린 문장)' if c[0] in ('고객 질문', '상담원 안내', '상담 이력') else '저장'],
        color='8A1F1F' if c[5] else '191919'); r += 1
r += 1
row(r, ['상태', '뜻', '', ''], bold=True, fill=PatternFill('solid', fgColor='EFEEEA')); r += 1
for k, v in STATUS_MEANING.items(): row(r, [k, v]); r += 1
r += 1
g.cell(row=r, column=1, value='작성 예시 (가상 인물 — 이 행은 업로드 시트에 넣지 마세요)').font = Font(name=F, bold=True, size=10); r += 1
ex = ['김예시', '박예시', '010-0000-0000', '010-0000-0001', '2026-11-29', '전화', '문과', '여', '검정고시',
      '개강 일정 / 베이직코스 비용 / 기숙사 남녀 분리 여부 / 모의고사 주기', '베이직코스·코스픽 비용 차이 안내 / 조기선발반 안내', '안소나', '방문예약', '2026-12-23', '2026-12-05', '2026-12-23', None, '2027-01-09',
      '11/29 안소나) 부재\n12/5 강희은) 학생 직접 문의, 이투스기숙과 차이 문의, 조기선발반 안내\n12/23 홍석재) 2월 빠른 반 입소 희망, 1/10 방문상담 예약', '백용기']
for j, (c, v) in enumerate(zip(COLS, ex), 1):
    h = g.cell(row=r, column=j, value=c[0]); h.font = Font(name=F, size=9, bold=True, color='FFFFFF'); h.fill = PII_FILL if c[5] else H_FILL
    e = g.cell(row=r + 1, column=j, value=v); e.font = Font(name=F, size=9, color='0000FF'); e.alignment = Alignment(wrap_text=True, vertical='top')
    if j > 4: g.column_dimensions[get_column_letter(j)].width = max(g.column_dimensions[get_column_letter(j)].width or 10, 12)
g.row_dimensions[r + 1].height = 60
r += 3
g.cell(row=r, column=1, value='기존 상담일지(21열)에서 옮기는 법').font = Font(name=F, bold=True, size=11); r += 1
MAP = [('1열 학생 이름', '학생 이름'), ('9열 학부모 이름', '학부모 이름'), ('8열 학생 연락처', '학생 연락처'), ('10열 학부모 연락처', '학부모 연락처'),
       ('4열 계열 / 5열 성별 / 6열 학력', '계열 / 성별 / 학력 구분'), ('13열 접수 경로(·)', '접수 경로 — 비어 있던 칸은 꼭 채우기'),
       ('14열 최초 상담원', '최초 상담원'), ('15열 상담 내용', '고객 질문 / 상담원 안내로 나눠 적기 ("~문의"는 질문, "~안내"는 안내)'),
       ('16열 담당자', '담당자'), ('18열 상태 일자 / 19열 상태', '상태 일자(연도까지) / 상태(목록) — 연락금지는 재컨택금지로'),
       ('(없던 열)', '재컨택 1차/2차/3차 — 이력에서 재컨택한 날짜를 옮겨 적기'),
       ('(없던 열)', '재컨택 예정일 — 다음 연락하기로 한 날'), ('20열 후속 상담 / 21열 최근 메모', '상담 이력 한 칸에 합치기(날짜 순, 한 줄에 하나)'),
       ('(없던 열)', '최초 문의일 — 이력의 첫 날짜 또는 실제 첫 문의일'), ('7열 생년월일, 2·3·11·12·17열', '옮기지 않음')]
row(r, ['기존 열', '', '새 양식 열', ''], bold=True, fill=PatternFill('solid', fgColor='EFEEEA')); r += 1
for a, b in MAP: row(r, [a, '', b]); g.merge_cells(start_row=r, start_column=1, end_row=r, end_column=2); r += 1
g.sheet_view.showGridLines = False

# 업로드 시트를 맨 앞(앱은 첫 시트만 읽음), 안내를 두 번째로
wb.move_sheet('작성 안내', offset=-1)
wb.active = 0
import os
out = os.path.join(os.path.dirname(__file__), '..', 'public', 'upload-template.xlsx')
wb.save(out); print(out, wb.sheetnames)
