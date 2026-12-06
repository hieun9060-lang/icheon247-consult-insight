"""비식별 가상 상담일지 생성기 (실제 데이터 사용 금지).
- 이름: 무작위 음절 조합 / 연락처: 010-0000-XXXX(미할당 대역) / 생년월일: 무작위
- 실제 상담일지와 같은 21열 헤더 없는 구조 + 헤더 있는 CSV + 갱신용 XLSX
"""
import csv, random, datetime as dt, os, sys
from openpyxl import Workbook

random.seed(247)
OUT = os.path.join(os.path.dirname(__file__), '..', 'samples')
os.makedirs(OUT, exist_ok=True)
SYL = list('가나다라마바사아자차카타파하고노도로모보소오조초코토포호구누두루무부수우주추')
STAFF = ['상담일', '상담이', '상담삼', '상담사']
def name(): return ''.join(random.choice(SYL) for _ in range(3))
def phone(i): return f'010-0000-{i:04d}'
def md(d): return f'{d.month}/{d.day}'

Q = ['개강일정 문의', '베이직코스 비용 문의', '기숙사는 남여 분리가 완전히 되어있는지', '모의고사는 매주 보는지', '입소하면 결과는 좋은지 문의',
     '휴대폰 관리는 어떻게 하는지', '외박은 언제 가능한지', '코스픽 프로그램이 뭔지', '조기선발반 문의', '수업료 분납 가능한지', '셔틀 운행 여부 문의',
     '이투스기숙과 247기숙이 뭐가 다른지', '강사진 문의', '식사는 어떻게 나오는지', '방문상담 가능한지', '30% 할인 조건 문의', '프리재수조기선발반 일정 문의',
     '숙소픽이 뭔지', '중도입소 가능한지', '성적 향상 사례가 있는지']
G = ['베이직코스와 픽에 따라 가격 다른 것 안내', '4중관리 안내', '수업료 30% 할인 조건 안내', '방문상담 예약 안내', '모의고사 일정 안내', '기숙사 남녀 동 분리 설명',
     '개강일 안내 문자 발송', '코스픽 설명', '셔틀 노선 안내']
HOLDS = ['가격이 부담돼서 아버님과 상의 후 연락 준다고 함', '메가 기숙이랑 비교 중이라 고민', '수능 성적 나오면 결정한다고 함', '다른 기숙학원도 알아보는 중', '학생이 기숙 생활 싫어해서 보류']
POS = ['시설 마음에 들어하심', '관리 시스템 만족하심, 등록 의사 있음', '설명 듣고 긍정적']
NEG = ['비용이 비싸다고 하심', '거리가 멀어서 걱정하심']
CHANNEL = ['전화', '홈페이지', '네이버블로그', '지인소개', '카페', '인스타그램', '']

REF = dt.date(2026, 12, 6)
start = dt.date(2026, 10, 12)

def make(i, base_date, extra_days=0):
    d0 = base_date
    hist = []
    st, sd = '상담중', None
    t = d0
    hist.append(f'{md(t)} {random.choice(STAFF)}) ' + random.choice(['부재', '학생이 문의전화함, ' + random.choice(Q), '어머님 통화, ' + random.choice(Q) + ', ' + random.choice(G)]))
    r = random.random()
    steps = random.randint(1, 3)
    for _ in range(steps):
        t = t + dt.timedelta(days=random.randint(2, 9))
        if t > REF + dt.timedelta(days=extra_days): break
        k = random.random()
        if k < .25: hist.append(f'{md(t)} {random.choice(STAFF)}) 부재')
        elif k < .45: hist.append(f'{md(t)} {random.choice(STAFF)}) {random.choice(HOLDS)}'); st, sd = '보류', t
        elif k < .6: hist.append(f'{md(t)} {random.choice(STAFF)}) {random.choice(POS)} / {random.choice(G)}')
        elif k < .7: hist.append(f'{md(t)} {random.choice(STAFF)}) {random.choice(NEG)}')
        else: hist.append(f'{md(t)} {random.choice(STAFF)}) {random.choice(Q)}, {random.choice(G)}')
    latest = ''
    if r < .45:
        t2 = t + dt.timedelta(days=random.randint(1, 5))
        if t2 <= REF + dt.timedelta(days=extra_days):
            latest = f'{md(t2)} {random.choice(STAFF)}) 방문상담 예약'
            st, sd = '방문예약', t2
            if random.random() < .6:
                t3 = t2 + dt.timedelta(days=random.randint(2, 6))
                if t3 <= REF + dt.timedelta(days=extra_days):
                    hist.append(f'{md(t3)} {random.choice(STAFF)}) 방문상담 진행, {random.choice(POS)}')
                    st, sd = '방문', t3
                    if random.random() < .55:
                        t4 = t3 + dt.timedelta(days=random.randint(1, 4))
                        if t4 <= REF + dt.timedelta(days=extra_days): st, sd = '등록', t4
    summary = ' / '.join(random.sample(Q, random.randint(2, 4))) + (' / ' + random.choice(G) if random.random() < .5 else '') + ' 후 종료'
    return [name(), '', '', random.choice(['문과', '이과', '이과', '예체능']), random.choice(['남', '여']),
            random.choice(['졸업', '졸업', '검정고시', '재학']), f'0{random.randint(7,9)}.{random.randint(1,12):02d}.{random.randint(1,28):02d}',
            phone(i), name(), phone(5000 + i), '', '', random.choice(CHANNEL), random.choice(STAFF), summary, random.choice(STAFF), ' ',
            md(sd) if sd else '', st, '\n'.join(hist), latest]

rows = []
for i in range(1, 161):
    base = start + dt.timedelta(days=random.randint(0, (REF - start).days))
    rows.append(make(i, base))

# 업로드 1: 헤더 없는 TSV(엑셀 복사 붙여넣기와 동일)
with open(os.path.join(OUT, 'sample_1_headerless.tsv'), 'w', encoding='utf-8', newline='') as f:
    w = csv.writer(f, delimiter='\t', quoting=csv.QUOTE_MINIMAL)
    for r in rows[:120]: w.writerow(r)

# 업로드 2(갱신): 기존 고객 40명 재포함(이력 추가·상태 변경) + 신규 40명 + 연락금지/환불 사례, XLSX
upd = []
for r in rows[80:120]:
    r = list(r)
    r[19] = r[19] + f'\n12/6 상담일) 재통화, ' + random.choice(HOLDS + POS)
    upd.append(r)
upd[0][18], upd[0][17] = '등록', '12/6'
upd[1][18], upd[1][17] = '환불', '12/6'
upd[2][18], upd[2][17] = '연락금지', '12/5'
upd[2][19] += '\n12/5 상담이) 학부모님 더 이상 연락하지 말아 달라고 하심'
upd += rows[120:160]
wb = Workbook(); ws = wb.active; ws.title = '상담일지'
for r in upd: ws.append(r)
wb.save(os.path.join(OUT, 'sample_2_update.xlsx'))

# 업로드 3: 연락금지 고객이 다시 '상담중'으로 올라오는 경우(보호 테스트) + 헤더 있는 CSV
hdr = ['학생명', '비고1', '비고2', '계열', '성별', '학력', '생년월일', '학생연락처', '학부모명', '학부모연락처', '비고3', '비고4', '접수경로', '최초상담원', '상담내용', '담당자', '비고5', '상태일', '상태', '상담이력', '최근메모']
dnc_again = list(upd[2]); dnc_again[18], dnc_again[17] = '상담중', '12/6'
with open(os.path.join(OUT, 'sample_3_with_header.csv'), 'w', encoding='utf-8-sig', newline='') as f:
    w = csv.writer(f); w.writerow(hdr); w.writerow(dnc_again)
    for r in rows[:5]: w.writerow(r)  # 완전 중복 → 변화 없어야 함
print('ok', len(rows[:120]), len(upd), 6)
