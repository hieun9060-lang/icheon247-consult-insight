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
 # 제목(마스터 시트와 같은 이름), 필수, 폭, 형식, 목록키, 개인정보, 적는 법
 ('상담번호', '필수', 10, '@', None, False, '마스터 시트의 상담번호 그대로. 고객마다 바뀌지 않는 번호(같은 고객 묶기)'),
 ('등록번호', '해당 시', 10, '@', None, False, '등록생만: 마스터 시트의 등록번호 그대로. 앱 설정 > 모집반에 반별 등록번호를 넣어 두면 어느 반 등록생인지 셈(앱에 저장하지 않음)'),
 ('상담일', '필수', 12, 'yyyy-mm-dd', None, False, '처음 문의한 날. 연도까지. 주차별 신규 문의 기준'),
 ('상담\n구분', '필수', 10, '@', '상담 구분', False, '상담 방식: 전화 / 방문 / 온라인'),
 ('등록\n구분', '해당 시', 10, '@', '등록 구분', False, '등록한 고객만: 등록한 방식(전화 / 방문 / 온라인). 예) 전화 상담 후 방문해서 등록 → 방문. 값이 있으면 앱이 등록으로 셈'),
 ('방문일', '해당 시', 12, 'yyyy-mm-dd', None, False, '방문상담한 날'),
 ('반', '권장', 10, '@', None, False, '마스터 시트의 반 그대로(계열·반 분석)'),
 ('이름', '권장', 10, '@', None, True, '저장하지 않음. 상담 내용 속 이름 가리기에만 사용'),
 ('성별', '권장', 6, '@', '성별', False, '목록에서 선택(숙소 수요 분석)'),
 ('학생번호', '셋 중 하나 필수', 15, '@', None, True, '학생 휴대폰. 저장하지 않고 같은 고객 판별용 암호값만 남음'),
 ('대표보호자\n이름', '권장', 10, '@', None, True, '저장하지 않음'),
 ('대표보호자\n번호', '셋 중 하나 필수', 15, '@', None, True, '저장하지 않고 같은 고객 판별용 암호값만 남음'),
 ('보호자\n이름', '선택', 10, '@', None, True, '저장하지 않음'),
 ('보호자\n번호', '선택', 15, '@', None, True, '저장하지 않고 같은 고객 판별용 암호값만 남음'),
 ('상담자', '권장', 9, '@', None, False, '전화 상담한 직원'),
 ('전화 상담 내용', '권장', 45, '@', None, False, '고객이 물은 것은 "~문의", 우리가 설명한 것은 "~안내"로 끝맺고 " / "로 구분하면 질문·안내가 정확히 나뉨'),
 ('방문\n상담자', '해당 시', 9, '@', None, False, '방문 상담한 직원'),
 ('방문 상담 내용', '해당 시', 45, '@', None, False, '방문 상담 내용. 적는 법은 전화 상담 내용과 같음'),
 ('재컨택일', '권장', 12, 'yyyy-mm-dd', None, False, '마지막으로 재컨택한 날(마스터 시트처럼 덮어써도 됨 — 앱이 올릴 때마다 이력으로 쌓음)'),
 ('재컨택 구분', '권장', 16, '@', None, False, '그 재컨택의 결과 그대로(등록 / 부재 / 성적표 이후 재컨택 / 타학원(메가스터디) 등)'),
 ('재컨택 발신 (반영 o)', '권장', 40, '@', None, False, '우리가 건 재컨택 내용. 한 줄에 하나 "12/5 강희은) 내용" — 재컨택으로 집계'),
 ('재컨택 수신(재상담, 반영 x)', '권장', 40, '@', None, False, '고객이 다시 걸어온 상담. 같은 형식 — 상담 기록으로만 남고 재컨택으로 세지 않음'),
 ('최신 등록일', '해당 시', 12, 'yyyy-mm-dd', None, False, '등록한 날(등록 구분이 등록일 때)'),
 ('코스픽\n(기본/표준/밀착)', '해당 시', 12, '@', '코스픽', False, '목록에서 선택(코스별 등록 분석)'),
 ('특이사항', '선택', 30, '@', None, False, '상담에 참고할 메모. 건강·주소 등 민감 정보는 적지 않기'),
 ('수강료 할인 상세내역\n일회성 할인(프로모션) 적용 후 삭제함', '선택', 30, '@', None, False, '적용한 할인·프로모션(프로모션 반응 분석)'),
 ('최초 취소 시점', '해당 시', 12, 'yyyy-mm-dd', None, False, '등록 후 취소·환불한 날'),
]
LISTS = {
 '상담 구분': ['전화', '방문', '온라인'],
 '등록 구분': ['전화', '방문', '온라인'],
 '성별': ['남', '여'],
 '코스픽': ['기본', '표준', '밀착'],
}
_UNUSED_STATUS = {'상담중': '상담 진행 중(결정 전)', '부재': '연락이 닿지 않음', '보류': '고민·비교·상의 중', '방문예약': '방문상담 날짜를 잡음', '방문': '방문상담을 함',
  '접수': '원서·예약금 접수', '등록': '등록 확정', '환불': '등록 후 환불', '취소': '등록(접수) 후 입소 전 취소', '재컨택금지': '다시 연락하지 말라고 요청함 — 앱이 재컨택 대상에서 영구 제외(관리자만 해제)'}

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
ws.row_dimensions[1].height = 48
ws.freeze_panes = 'B2'
ws.auto_filter.ref = f'A1:{get_column_letter(len(COLS))}{N + 1}'

lst = wb.create_sheet('목록')
for j, (k, vals) in enumerate(LISTS.items(), 1):
    h = lst.cell(row=1, column=j, value=k); h.font = H_FONT; h.fill = H_FILL
    for r, v in enumerate(vals, 2): lst.cell(row=r, column=j, value=v).font = Font(name=F, size=10)
    lst.column_dimensions[get_column_letter(j)].width = 14
lst.cell(row=1, column=7, value='목록 값을 추가하려면 해당 열 맨 아래에 이어서 적으세요(빈칸 없이).').font = Font(name=F, size=9, italic=True, color='666666')
for j, (k, vals) in enumerate(LISTS.items(), 1):
    col = get_column_letter(j)
    target = [i for i, c in enumerate(COLS, 1) if c[4] == k][0]
    extra = 10
    dv = DataValidation(type='list', formula1=f"=목록!${col}$2:${col}${len(vals) + 1 + extra}", allow_blank=True,
                        showErrorMessage=True, errorStyle='warning', errorTitle='목록에 없는 값',
                        error=f'"{k}"은(는) 목록에서 선택해 주세요. (목록 시트에 값을 추가할 수 있습니다)')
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
 '1. 열 순서와 열 이름은 학원 마스터 상담 시트와 같습니다. 분석에 필요한 열만 남겼으니, 마스터 시트에서 같은 이름의 열을 그대로 복사해 붙이면 됩니다. 제목 행(1행)은 고치지 마세요.',
 '2. 한 행 = 고객 한 명(상담번호 하나). 상담 구분은 상담 방식, 등록 구분은 등록한 고객만 등록한 방식(전화·방문·온라인)을 적습니다. 앱은 등록 구분·최신 등록일이 있으면 등록, 방문일이 있으면 방문, 최초 취소 시점이 있으면 취소로 셉니다.',
 '3. 진한 빨간색 제목(이름·번호) 열은 앱에 저장되지 않습니다. 이름은 상담 내용 속 이름 가리기에, 번호는 같은 고객 묶기에만 쓰입니다.',
 '4. 상담 구분·등록 구분·코스픽은 목록에서 고릅니다. 날짜(상담일·방문일·재컨택일·최신 등록일·최초 취소 시점)는 연도까지 날짜로 적습니다. 재컨택 금지 고객은 재컨택 구분에 "재컨택 거부"처럼 적으면 앱이 이후 연락 대상에서 영구 제외합니다.',
 '5. 재컨택: 마스터 시트처럼 재컨택일(마지막 연락한 날)과 재컨택 구분(결과)을 덮어써도 됩니다. 앱은 업로드할 때마다 그 시점의 값을 이력으로 쌓아 1차·2차·3차를 만듭니다. 그래서 재컨택을 한 주에는 꼭 업로드해 주세요(매주 1회 이상, 재컨택이 많은 날은 그날). 두 업로드 사이에 두 번 연락했다면 "재컨택 발신"에 "12/5 홍길동) 부재"처럼 날짜를 붙여 적으면 빠지지 않습니다. 고객이 다시 걸어온 상담은 "재컨택 수신"에 적으면 재컨택으로 세지 않습니다.',
 '6. 마스터 시트의 생년월일·학교·주소·현금영수증·메디컬룸·결핵검사·성적·퇴소 정보는 분석에 쓰지 않아 양식에서 뺐습니다. 옮기지 마세요.',
 '7. 매주 같은 파일을 통째로 올려도 됩니다. 이미 올라간 기록은 다시 쌓이지 않고, 바뀐 상태와 새 내용만 반영됩니다.',
]
for k, t in enumerate(notes, 3):
    g.cell(row=k, column=1, value=t).font = Font(name=F, size=10); g.merge_cells(start_row=k, start_column=1, end_row=k, end_column=4)
    g.cell(row=k, column=1).alignment = Alignment(wrap_text=True, vertical='top'); g.row_dimensions[k].height = 28
r = 11
row(r, ['열', '필수 여부', '적는 법', '앱 저장'], bold=True, fill=PatternFill('solid', fgColor='EFEEEA')); r += 1
for c in COLS:
    row(r, [c[0], c[1], c[6], '저장 안 함' if c[5] else '저장(가린 문장)' if any(k in c[0] for k in ('내용', '재컨택 발신', '재컨택 수신', '특이사항', '할인')) else '저장'],
        color='8A1F1F' if c[5] else '191919'); r += 1
r += 1
row(r, ['앱이 세는 기준', '어느 칸으로', '', ''], bold=True, fill=PatternFill('solid', fgColor='EFEEEA')); r += 1
for k, v in [('문의', '상담일'), ('방문', '방문일'), ('등록', '등록 구분 또는 최신 등록일'), ('취소·환불', '최초 취소 시점'), ('재컨택', '재컨택일 + 재컨택 구분(업로드할 때마다 이력으로 쌓임), 재컨택 발신의 날짜 줄'), ('재컨택 금지', '재컨택 구분·발신 내용에 "재컨택 거부/금지", "연락하지 말아 달라"')]: row(r, [k, v]); r += 1
r += 1
g.cell(row=r, column=1, value='작성 예시 (가상 인물 — 이 행은 업로드 시트에 넣지 마세요)').font = Font(name=F, bold=True, size=10); r += 1
ex = ['2028-0001', '(반 등록번호)', '2026-11-29', '전화', '방문', '2027-01-10', '자연반', '김예시', '여', '010-0000-0000', '박예시', '010-0000-0001', '', '',
      '안소나', '개강일정 문의 / 기숙사 남녀 분리 여부 문의 / 베이직코스와 코스픽 비용 차이 안내', '', '',
      '2026-12-23', '성적표 이후 재컨택',
      '12/5 강희은) 조기선발반 안내, 이투스기숙과 차이 설명\n12/23 홍석재) 2월 빠른 반 입소 희망, 1/10 방문상담 예약', '12/28 안소나) 학부모 재문의, 수업료 분납 문의',
      '2027-01-10', '표준', '', '', '']
for j, (c, v) in enumerate(zip(COLS, ex), 1):
    h = g.cell(row=r, column=j, value=c[0]); h.font = Font(name=F, size=9, bold=True, color='FFFFFF'); h.fill = PII_FILL if c[5] else H_FILL
    e = g.cell(row=r + 1, column=j, value=v); e.font = Font(name=F, size=9, color='0000FF'); e.alignment = Alignment(wrap_text=True, vertical='top')
    if j > 4: g.column_dimensions[get_column_letter(j)].width = max(g.column_dimensions[get_column_letter(j)].width or 10, 12)
g.row_dimensions[r + 1].height = 60
r += 3
g.cell(row=r, column=1, value='마스터 상담 시트에서 옮기는 법').font = Font(name=F, bold=True, size=11); r += 1
MAP = [('양식의 27개 열 전부', '마스터 시트에서 같은 이름의 열을 그대로 복사(상담번호·등록번호·상담일·상담 구분·등록 구분·방문일·반·이름·성별·학생번호·보호자 이름/번호·상담자·전화/방문 상담 내용·방문 상담자·재컨택일·재컨택 구분·재컨택 발신/수신·최신 등록일·코스픽·특이사항·수강료 할인 상세내역·최초 취소 시점)'),
       ('옮기지 않는 열', '잔액문자·표준완납·사용X·학교·생년월일·현금영수증·등록문자·지난 등록일·예정일·입소일·숙소 확인·메디컬룸·기타·반배정 기준·국/수/영/탐·제출한 성적표·사전조사·LMCT·결핵검사·공항픽업·주소·1~3차 퇴소·입소 전형·재원기간')]
row(r, ['마스터 시트', '', '업로드 양식', ''], bold=True, fill=PatternFill('solid', fgColor='EFEEEA')); r += 1
for a, b in MAP:
    row(r, [a, '', b]); g.merge_cells(start_row=r, start_column=1, end_row=r, end_column=2); g.row_dimensions[r].height = 42; r += 1
g.sheet_view.showGridLines = False

# 업로드 시트를 맨 앞(앱은 첫 시트만 읽음), 안내를 두 번째로
wb.move_sheet('작성 안내', offset=-1)
wb.active = 0
import os
out = os.path.join(os.path.dirname(__file__), '..', 'public', 'upload-template.xlsx')
wb.save(out); print(out, wb.sheetnames)
