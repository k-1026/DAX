"""업종별 공실 추천 점수 엔진 (v2).

총점 = Σ(그룹 가중치 × 그룹 점수) ÷ Σ(데이터가 있는 그룹의 가중치)
그룹 점수 = Σ(세부 비중 × 인자 점수) ÷ Σ(데이터가 있는 인자의 세부 비중)
  → 데이터가 없는 인자는 채우지 않고 빼고, 같은 그룹 안에서 비중을 재분배한다.
  → 기준값은 대구 전체 분포로 고정(절대평가). 예외: 임대료 부담+보증금(이용자 예산 안 후보의 분위수), 면적 적합도(희망 면적).

v1과 달라진 것 (설계 문서 3-1장 결정, 2026-11-16~17)
  1. 업종 분류: 엔진 안의 키워드(USE_KW) 대신 classify_use.py(v2)를 쓴다.
     추천용도 칸이든 특징 칸이든 업종 말이 걸리면 명시 100. 약국·동물병원 등은 8업종 밖.
  2. 층 점수표와 기본 면적: 손으로 적은 값 대신 v2 분류 결과(추천용도 + 특징 합계)에서 계산해 config에 고정한다.
     층 점수 = 40 + 60 × 리프트 ÷ 업종 최대 리프트 (하한 40은 가설)
  3. 세부 업종 10개(5개 대분류 × 2): 층 점수표와 기본 면적만 따로 갖는다.
     가중치·교통 비율·배후 수요·상권 활성도·건물 용도·용도 일치도는 대분류 것을 쓴다.
  4. 층 인자 제외: 층 분포가 전체 매물과 구분되지 않으면(적합도 카이제곱 p >= 0.05) 층 인자를 쓰지 않는다.
     지금은 세부 업종을 고르지 않은 공연문화와 소매>전시장·쇼룸이 해당한다.
  5. 임대료 부담 + 보증금을 한 인자로 합침 (2026-11-17, 0.스코어링 최종중/임대료 부담+보증금/ 세 문서):
     후보 = 월세 ≤ 월세 상한 A 그리고 보증금 ≤ 보증금 상한 B (입력한 칸만, 둘 다 없으면 대구 전체)
     환산 월 임대료 = 월세 + 보증금 × 1% (한국부동산원 환산임대료, 전환율 연 12% = 상가임대차법 시행령 제5조 상한)
     후보의 10%·20%…90% 분위값에 100·90…20점, 가장 비싼 후보 10점, 사이는 선형 보간. 관리비는 넣지 않음.
     후보 밖 매물은 이 인자가 비고(화면에서는 필터로 숨김), 무권리 +10 가점은 없앰. 세부 비중은 두 인자의 합(50+20, 공연문화 40+30).
  6. 좌표(경도·위도)가 없는 매물은 반영률과 관계없이 추천 대상에서 뺀다 (2026-11-18).
     5번 통합 뒤 예산 미입력이면 비용 반영률이 올라, 입지 그룹이 통째로 빈 48건이 일부 업종에서 반영률 60을 넘었기 때문.
  7. 공간 인자 보완 (2026-11-23~25 시험, 11-25 적용, 기록: 09.스코어링/공간_작업기록_1123.md, 결정 D1·D5·D7~D10):
     층: 수축 선택비, 점수 = 100 × 선택비' ÷ 업종 최대 (지하 포함 4구간, 하한 40·지하 일괄 40·p ≥ 0.05 층 인자 제외 없앰)
         선택비' = 수축 비율 ÷ 전체 비율, 수축 비율 = (업종 개수 + m × 전체 비율) ÷ (업종 매물 수 + m), 구간마다 합 1로 다시 나눔.
         m은 층 구간마다 대분류 8개의 베타-이항 주변우도 최대(경험적 베이즈). 세부 업종은 소속 대분류의 수축 비율 쪽으로 당김.
     면적 적합도 (희망 면적 없음): 면적 11구간(10분위 + 95% 분위로 마지막 구간을 나눔) 수축 선택비, 같은 식으로 점수.
         구간 가운데(log 면적 중앙값) 사이는 log 면적으로 선형 보간.
     면적 조건 (희망 면적 있음): 최소 면적 미만(·최대 면적 초과) 매물은 추천에서 뺌. 통과한 매물은 면적 적합도를 비우고
         공간 그룹 안에서 재분배(조건으로 이미 걸렀으므로 점수로 두 번 세지 않음). 면적 없는 매물도 조건을 확인할 수 없어 뺌.
     건물 연식: 헤도닉 회귀(같은 동·층·면적·유형에서 연식별 ㎡당 임대료) 단조 곡선. 업종 공통.
     공간 그룹 안 비중: 업종별로 판별력(AUC, 중개사 추천용도) 최적 + 인자마다 최소 10 (중첩 5겹 교차검증).
  8. 입지 인자 보완 (2026-11-26~30 시험, 11-30 적용, 기록: 09.스코어링/입지_작업기록_1126.md, 결정 D11~D15·D2):
     입지 공통 규칙 (가) 역할 나눔: 위치 가치 = 시장 가치(임대료 헤도닉) 공통 곡선. 업종 맞춤 곡선은 점포 AUC 0.6 이상 +
       상위 후보가 뚜렷이 오르고 AUC가 내리지 않을 때만 (교육 배후 수요, 의료 지하철·배후 수요).
     지하철 (D11): 대경선 포함 가장 가까운 역 직선거리, 시장 가치 곡선 163m 100 · 355m 86 · 633m 이상 73.
       의료만 상가정보 점포 10분위 수축 선택비 곡선 (대경선 포함 역으로 다시 만듦).
     버스 (D12): 시장 가치 곡선 41m 100 · 82~120m 92 · 183m 91 · 285m 이상 79.
     지하철 : 버스 (D13): 전 업종 60 : 40 (사무업무 70 : 30 없앰).
     상권 활성도 (D14): 전 업종 반경 200m 안 전체 상가 수 → 시장 가치 곡선 (44곳 이하 70.5 ~ 446곳 이상 100). 백분위 없앰.
     배후 수요 (D15): 반경 300m. 교육 6~18세 · 의료 종사자 업종별 점포 선택비 곡선, 나머지 6개 업종 20~49세 시장 가치 곡선.
     입지 그룹 안 비중 (D2): 교통 · 활성도 · 배후 수요 = 40 · 30 · 30 (점수 1점당 임대료 계수 43·28·29), 교육만 30 · 20 · 50.
     측정값은 location_factors_v2.py → 입지인자_v2.csv. 외부인자_v1.csv는 v1 엔진용으로 그대로 둠.
  9. 산식 기준본 v3 (2026-11-30 → 점수_v3.*). 12/1부터 기본 실행 = v3. --formula v2 로 돌리면 점수_v2.*를 그대로 재현한다.
     신은혜 새 기준(origin/신은혜 스코어링 인자 검증/, 11-23~26)을 넣고 공간·입지는 그대로:
     용도 일치도 명시 100 · 다용도 50 · 그 밖 25 (classify_use v3: 연습실 → 공연문화, 점핑 → 운동시설),
     가성비 (월세 + 보증금 × 1%) ÷ 전용면적, 같은 동 + 층 · 연식 · 면적 구간에서 10건까지 단계별로 풀기 (build_value_v3),
     임대료 부담+보증금 후보 30건 미만이면 경계값을 대구 전체로, 예산 상한을 넘는 매물은 추천 제외, 건물 용도 = 건물용도_v2.csv (building_use.py 11-25 규칙).
     합동 결정 (11-30 권혜림 제안, 12/1 신은혜 이견 없어 확정): D2 비용 · 업종 적합 그룹 안 비중 = CRITIC (S_V3),
     D7 건물 용도 확인필요 = 같은 주용도 확실한 매물 중앙값으로 채움 (impute_building, 건물용도_추정 열), D3 그룹 가중치는 가설 유지.
  v1 엔진은 scoring_engine_v1.py에 그대로 남겨 두었다(점수_v1.* 재현용).

입력
  data/07.대구_매물유형별_csv/대구_구역별_매물 (최종).csv   기본 매물
  data/09.스코어링/입지인자_v2.csv                         역 거리(대경선 포함), 상가 수 200m, 인구·종사자 300m (location_factors_v2.py)
  data/09.스코어링/건물용도_v1.csv                         건물 용도 적합성 (building_use.py)
출력
  data/09.스코어링/점수_v2.csv          매물별 공통 인자 점수 + 업종·세부 업종별 총점·그룹 점수·인자 점수
  data/09.스코어링/점수_v2_config.json  이 엔진의 가중치·기준값 (화면과 피드백 스냅샷이 같은 값을 쓰도록)
  data/09.스코어링/점수_v2_검사.json    분포, 데이터 반영률, 업종 간 상위 10개 겹침

실행: py -I data/scripts/scoring_engine.py [--formula v2] [--rent 300] [--deposit 3000] [--min-area 80] [--max-area 200]
    (만원·㎡, --budget은 --rent와 같음, --want는 --min-area와 같음)
"""
import csv
import json
import math
import os
import re
import sys
from collections import Counter
from datetime import date
from statistics import median

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))   # -I 실행에서도 같은 폴더의 분류 모듈을 읽도록
import classify_use as cu  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
DATA = os.path.join(ROOT, "data")
OUT = os.path.join(DATA, "09.스코어링")
LISTING_CSV = os.path.join(DATA, "07.대구_매물유형별_csv", "대구_구역별_매물 (최종).csv")
EXT_CSV = os.path.join(OUT, "외부인자_v1.csv")     # 11-30 이전 입지(활성도·배후 수요 백분위). v2 엔진은 읽지 않음
LOC_CSV = os.path.join(OUT, "입지인자_v2.csv")
BLD_CSV = os.path.join(OUT, "건물용도_v1.csv")
VERSION = "v2"
TODAY = date(2026, 11, 10)

CATS = ["식음료", "소매", "뷰티", "공연문화", "사무업무", "교육", "의료", "운동시설"]
GROUPS = ["비용", "공간", "입지", "업종적합"]
FACTORS = {"비용": ["임대료보증금", "가성비"], "공간": ["층", "면적적합도", "건물연식"],
           "입지": ["교통", "상권활성도", "배후수요"], "업종적합": ["용도일치도", "건물용도"]}

# 비용 세부 비중: 임대료 부담+보증금 = 기존 임대료 부담 + 보증금 비중의 합 (50 + 20 = 70, 공연문화 40 + 30 = 70)
S_DEFAULT = {"비용": [70, 30], "업종적합": [40, 60]}
# 공간 그룹 안 비중 (층 · 면적 적합도 · 건물 연식), D1 2026-11-25: 판별력(AUC) 최적 + 인자마다 최소 10.
# 근거: 09.스코어링/공간_그룹안비중_D1_최소비중.json (space_weight_d1_min.py). 세부 업종은 대분류 비중을 따른다.
SPACE_W = {"식음료": [65, 15, 20], "소매": [75, 10, 15], "뷰티": [10, 60, 30], "공연문화": [20, 70, 10],
           "사무업무": [70, 20, 10], "교육": [65, 10, 25], "의료": [20, 45, 35], "운동시설": [25, 40, 35]}
# 11-25 이전 가설 비중 (비교·기록용)
SPACE_W_BEFORE = {"식음료": [50, 35, 15], "소매": [50, 35, 15], "뷰티": [50, 35, 15], "공연문화": [30, 50, 20],
                  "사무업무": [35, 45, 20], "교육": [35, 45, 20], "의료": [35, 45, 20], "운동시설": [35, 45, 20]}


# 입지 그룹 안 비중 (교통 · 상권 활성도 · 배후 수요), D2 2026-11-30: 점수 1점당 임대료 계수 비례 40·30·30,
# 교육만 업종별 배후 수요 곡선 비중 50 유지. 근거: 09.스코어링/입지_그룹안비중_D2.json, 입지_그룹안비중_D2_검증.json
LOC_W = {c: [40, 30, 30] for c in ["식음료", "소매", "뷰티", "공연문화", "사무업무", "의료", "운동시설"]}
LOC_W["교육"] = [30, 20, 50]
# 11-30 이전 가설 비중과 지하철 비율 (비교·기록용)
LOC_W_BEFORE = {"식음료": [30, 40, 30], "소매": [30, 40, 30], "뷰티": [30, 40, 30], "공연문화": [40, 40, 20],
                "사무업무": [50, 20, 30], "교육": [25, 25, 50], "의료": [25, 25, 50], "운동시설": [25, 25, 50]}
SUBWAY_BEFORE = {"사무업무": 0.7}
SUBWAY_SHARE = 0.6       # D13: 지하철 : 버스 = 60 : 40, 전 업종


def _s(base, c):
    return dict(base, 공간=SPACE_W[c], 입지=LOC_W[c])


# 그룹 가중치·비용·업종 적합 그룹 안 비중은 v1 그대로. floor(층 점수표)와 area_curve(면적 점수 곡선)는 실행할 때 계산한다.
PRESET = {
    "식음료":   {"g": [25, 20, 35, 20], "s": _s(S_DEFAULT, "식음료"), "subway": SUBWAY_SHARE},
    "소매":     {"g": [25, 20, 35, 20], "s": _s(S_DEFAULT, "소매"), "subway": SUBWAY_SHARE},
    "뷰티":     {"g": [25, 20, 35, 20], "s": _s(S_DEFAULT, "뷰티"), "subway": SUBWAY_SHARE},
    "공연문화": {"g": [35, 30, 20, 15], "s": _s(S_DEFAULT, "공연문화"), "subway": SUBWAY_SHARE},
    "사무업무": {"g": [35, 25, 30, 10], "s": _s(S_DEFAULT, "사무업무"), "subway": SUBWAY_SHARE},
    "교육":     {"g": [30, 20, 25, 25], "s": _s(S_DEFAULT, "교육"), "subway": SUBWAY_SHARE},
    "의료":     {"g": [20, 20, 25, 35], "s": _s(S_DEFAULT, "의료"), "subway": SUBWAY_SHARE},
    "운동시설": {"g": [30, 30, 20, 20], "s": _s(S_DEFAULT, "운동시설"), "subway": SUBWAY_SHARE},
}
# 층·면적 수축 선택비 (D5·D7, 2026-11-24): 점수 = 100 × 선택비' ÷ 업종 최대. 하한 없음
FLOOR_BANDS = ("1층", "2층", "3층이상", "지하")          # floor_band()의 0·1·2·3
SHRINK_GRID = [round(10 ** (x / 20), 2) for x in range(0, 101)]   # m 후보 1 ~ 100,000 (로그 간격)
AREA_QS = [10 * i for i in range(1, 10)] + [95]         # 면적 구간 경계: 10분위 + 95% 분위 (끝 구간 나누기, 11구간)
SUB_SEP = ">"            # 세부 업종 키: "식음료>배달전문"
# 구간 기준값 (x, 점수) — 사이는 선형 보간, 양끝은 끝값 유지. 근거는 대구 매물 2,717건 분포.
BP = {
    "가성비":   [(0.5, 100), (1.0, 60), (1.5, 20), (1.75, 0)],          # ㎡당 월세 ÷ 같은 동·층대 중앙값
    # 건물 연식 (D9, 2026-11-24): 헤도닉 회귀 연식 구간 계수 → 100 × exp(계수) ÷ 최대, 단조 감소로 정리.
    # x = 구간 가운데 경과연수(년). 37년 넘으면 47. 근거: 09.스코어링/건물연식_보완.json (building_age_review.py)
    "건물연식": [(2.9, 100), (7.8, 75), (11.8, 70), (18.2, 70), (23.0, 57), (28.6, 57), (32.3, 50), (37.0, 47)],
    # 입지 (2026-11-26~30 결정): 시장 가치 곡선 = 법정동 고정 헤도닉의 구간 계수 → 100 × exp(계수) ÷ 최대, 단조 정리.
    # x = 구간 가운데 값(매물 중앙값). 근거: 지하철거리_보완.json·대경선_포함_검토.json(D11), 버스거리_보완.json(D12),
    # 상권활성도_보완.json(D14), 배후수요_보완_후보.json "공통_시장가치_후보" 20~49세_300m(D15)
    "지하철":   [(163, 100.0), (355, 85.6), (633, 72.8)],                               # m, 대경선 포함 역
    "버스":     [(41, 100.0), (82, 92.4), (120, 92.4), (183, 90.6), (285, 78.5)],         # m
    "상권활성도": [(44, 70.5), (76, 71.1), (121, 72.3), (165, 81.4), (194, 90.0), (229, 92.7), (446, 100.0)],  # 200m 안 상가 수
    "배후수요": [(619, 75.7), (1031, 79.7), (1284, 79.7), (1485, 81.6), (1658, 81.6), (1850, 81.6), (2055, 82.6),
                 (2277, 92.1), (2650, 92.1), (3476, 100.0)],                                # 300m 안 20~49세 인구
}
# 입지 측정값 열 (입지인자_v2.csv)
LOC_COL = {"지하철": "역거리_대경선포함_m", "상권활성도": "상가수_200m", "배후수요": "인구20_49_300m"}
# 업종 맞춤 곡선 (입지 공통 규칙 11-27): 상가정보 점포 10분위 수축 선택비, 100 × ÷ 최대, 구간 가운데 사이 선형 보간.
# 근거: 의료 지하철 = 입지인자_v2_meta.json(대경선 포함 역, 11-30 다시 만듦), 배후 수요 = 배후수요_보완_후보.json "업종별_후보"
LOC_SPEC = {
    "의료": {"지하철": ("역거리_대경선포함_m", [(102, 100), (205, 42), (287, 38), (372, 34), (465, 27), (592, 24),
                                            (767, 25), (1030, 35), (1516, 30), (6242, 22)]),
             "배후수요": ("종사자_300m", [(322, 19.6), (772, 26.0), (1056, 26.0), (1302, 31.8), (1536, 33.7), (1804, 45.6),
                                       (2103, 51.5), (2515, 57.2), (3409, 79.6), (6270, 100.0)])},
    "교육": {"배후수요": ("인구6_18_300m", [(8, 15.6), (86, 12.6), (158, 20.5), (210, 19.9), (269, 23.6), (341, 27.4),
                                          (448, 37.2), (600, 48.6), (805, 62.6), (1298, 100.0)])},
}
# 11-30 이전 입지 식 (기록용. 엔진 점수에는 쓰지 않음)
LOC_LEGACY = {"지하철": [(250, 100), (500, 75), (850, 50), (1500, 20), (2000, 10)], "지하철_역": "대구교통공사 역만 (매물 파일 역거리_m)",
              "버스": [(60, 100), (100, 80), (150, 60), (250, 30)],
              "상권활성도": "업종 반경(식음료·소매·뷰티·공연문화·의료 300m, 교육·사무업무·운동시설 500m) 안 상가 수 → 대구 매물 중 백분위",
              "배후수요": "업종 반경 안 업종별 연령 지표 합 → 대구 매물 중 백분위 (외부인자_v1.csv)"}
# 임대료 부담+보증금: 고정 구간이 아니라 이용자 예산 안 후보로 매번 계산 (make_cost_scorer)
COST_RULE = {"환산": "월세 + 보증금 × 1%", "보증금_월환산율": 0.01, "관리비": "제외(화면에 따로 표시)",
             "후보": "월세 ≤ 월세 상한 그리고 보증금 ≤ 보증금 상한 (입력한 칸만, 둘 다 없으면 대구 전체)",
             "점수": "후보 10%~90% 분위값에 100·90·…·20점, 가장 비싼 후보 10점, 사이는 선형 보간"}
DEPOSIT_RATE = 0.01
COST_MARKS = [100 - 10 * k for k in range(9)]   # 10%~90% 분위값의 점수
COST_MAX_SCORE = 10                              # 가장 비싼 후보
# 결측 재분배는 인자 몇 개가 빌 때는 괜찮지만, 그룹 하나가 통째로 비면(예: 좌표 없음 → 입지 전체) 남은 그룹이
# 과대 반영되어 점수가 부풀 수 있다. 그래서 100점 배점 중 실제 값이 들어간 배점이 이 값 미만이면 추천 순위에서 뺀다.
MIN_COVERAGE = 60
# 좌표가 없으면 입지 그룹(교통·상권 활성도·배후 수요)과 건물 용도가 모두 비므로 반영률과 관계없이 추천에서 뺀다.
REQUIRE_COORD = True
VALUE_MIN_N = 10
USE_SCORE = {"명시": 100, "다용도": 60, "신호없음": 50, "타업종만": 30}
# ------------------------------------------------------------------ 산식 기준본 v3 (2026-11-30, --formula v3)
# 공간·입지(권혜림 11-25·11-30) + 신은혜 새 기준(스코어링 인자 검증/, 11-23~26). v2는 그대로 두고 비교한다.
FORMULA = "v2"
USE_SCORE_V3 = {"명시": 100, "다용도": 50, "그 밖": 25}          # 용도 일치도 3단계 (신은혜 11-23)
COST_MIN_POOL_V3 = 30                                            # 후보 30건 미만이면 경계값을 대구 전체로 (신은혜 11-26)
BLD_CSV_V3 = os.path.join(OUT, "건물용도_v2.csv")                 # building_use.py 11-25 규칙 수정본 (신은혜 e58d49a)
FORMULA_V3 = {"용도일치도": "명시 100 · 다용도 50 · 그 밖 25, 연습실 → 공연문화 · 점핑 → 운동시설 (classify_use v3)",
              "가성비": "(월세 + 보증금 × 1%) ÷ 전용면적, 같은 동 + 층 4구간 · 연식 6구간 · 면적 5구간에서 10건 될 때까지 단계별로 풀기 "
                        "(지상 6 · 지하 8단계), 자기 자신과 중복 매물 제외, 0.5배 100 · 1.0배 50 · 1.5배 25 · 1.75배 이상 0",
              "임대료보증금": "v2 식 + 후보 30건 미만이면 분위값·최고값을 대구 전체로 (후보는 그대로)",
              "예산밖": "월세 · 보증금 상한을 넣으면 넘는 매물은 추천 순위에서 뺌 (희망 면적과 같은 규칙, 비용 점수 빈칸 재분배 없앰)",
              "건물용도": "건물용도_v2.csv (사용승인일 1일, 위락 C, 500㎡ 기준, 옛 코드 Z3 · Z6 · Z8, 확인필요 규칙 5가지, 단지 내 상가 줄)",
              "그룹안비중": "D2 (11-30 권혜림 제안, 12/1 신은혜 이견 없어 확정): 비용 · 업종 적합 = CRITIC(최소~최대 정규화, 예산 미입력, v3 인자 점수) 반올림. "
                            "근거 09.스코어링/D2_비용업종적합_CRITIC_v3.json",
              "건물용도_빈칸": "D7 (11-30 권혜림 제안, 12/1 신은혜 이견 없어 확정): 확인필요 매물은 같은 대장 주용도의 확실한 매물(높음 · 보통) 업종별 중앙값으로 채움. "
                              "그 주용도 매물이 5건 미만이거나 주용도가 비면 업종 전체 중앙값(80). 점수_v3.csv 건물용도_추정 열로 화면에 표시",
              "그대로": "공간(11-25) · 입지(11-30) 식, 공간 · 입지 그룹 안 비중, 업종별 그룹 가중치(D3: 가설 유지 + 민감도), 반영률 60, 좌표 없는 매물 제외",
              "출처": "origin/신은혜 스코어링 인자 검증/ (b09f74e 문서, e58d49a 코드)"}
# 12/1 점검 수정 (v3만): 상권 활성도 곡선 = 근거 상권활성도_보완.json ③ 200m 법정동 "점수_단조" 10점 그대로.
# 결정문(D14)에 옮길 때 평평한 구간의 끝점 98 · 142 · 285곳이 빠져 평평해야 할 구간이 오르막이 됐었음. v2는 7점 그대로(점수_v2 재현).
BP_V3 = {"상권활성도": [(44, 70.5), (76, 71.1), (98, 71.1), (121, 72.3), (142, 72.3), (165, 81.4), (194, 90.0), (229, 92.7), (285, 92.7), (446, 100.0)]}
# D2 그룹 안 비중 (v3만). [임대료 부담+보증금, 가성비] · [용도 일치도, 건물 용도]
S_V3 = {"비용": {c: [49, 51] for c in ("식음료", "소매", "뷰티", "공연문화", "사무업무", "교육", "의료", "운동시설")},
        "업종적합": {"식음료": [58, 42], "소매": [54, 46], "뷰티": [53, 47], "공연문화": [47, 53],
                    "사무업무": [60, 40], "교육": [56, 44], "의료": [53, 47], "운동시설": [48, 52]}}
BLD_IMPUTE_MIN_N = 5          # D7: 같은 주용도 확실한 매물이 이보다 적으면 업종 전체 중앙값
# 11-25 이전 식 (검토 스크립트 재현·비교용. 엔진 점수에는 쓰지 않음)
LEGACY = {"면적_넓음": [(0.2, 100), (0.5, 70), (1.0, 40), (2.0, 10)], "면적_좁음": [(0.2, 100), (0.3, 60), (0.5, 20), (0.6, 0)],
          "건물연식": [(5, 100), (10, 85), (20, 65), (30, 45), (40, 30)], "층_하한": 40, "지하": 40}


def interp(bp, x):
    if x is None:
        return None
    if x <= bp[0][0]:
        return float(bp[0][1])
    for (x0, y0), (x1, y1) in zip(bp, bp[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    return float(bp[-1][1])


def num(s):
    try:
        return float(s)
    except (TypeError, ValueError):
        return None


def has_coord(L):
    return num(L.get("경도")) is not None and num(L.get("위도")) is not None


def recommendable(used, coord):
    return used >= MIN_COVERAGE and (coord or not REQUIRE_COORD)


def quantile(a, p):
    """선형 보간 분위수 (a는 정렬된 목록, p는 0~100)"""
    i = (len(a) - 1) * p / 100
    lo = int(i)
    hi = min(lo + 1, len(a) - 1)
    return a[lo] + (a[hi] - a[lo]) * (i - lo)


def converted_rent(L):
    m, d = num(L["월세"]), num(L["보증금"])
    return None if m is None or d is None else m + d * DEPOSIT_RATE


def make_cost_scorer(listings, rent_cap=None, dep_cap=None, min_pool=None):
    """임대료 부담+보증금 점수. 반환: ({매물번호: 점수 또는 None(후보 밖)}, 후보 요약)
    min_pool: 후보가 이 수 미만이면 경계값·가장 비싼 값을 대구 전체 매물로 구한다(후보는 그대로). v3 = 30."""
    pool, everyone = {}, []
    for L in listings:
        m, d = num(L["월세"]), num(L["보증금"])
        if m is None or d is None:
            continue
        everyone.append(m + d * DEPOSIT_RATE)
        if (rent_cap is None or m <= rent_cap) and (dep_cap is None or d <= dep_cap):
            pool[L["매물번호"]] = m + d * DEPOSIT_RATE
    if not pool:
        return {}, {"후보수": 0}
    small = min_pool is not None and len(pool) < min_pool
    costs = sorted(everyone if small else pool.values())
    cuts = [quantile(costs, p) for p in range(10, 100, 10)]
    marks = list(zip(cuts, COST_MARKS)) + [(costs[-1], COST_MAX_SCORE)]

    def score(c):
        if c <= marks[0][0]:
            return 100.0
        for (x0, y0), (x1, y1) in zip(marks, marks[1:]):
            if c <= x1:
                return float(y0) if x1 == x0 else y0 + (y1 - y0) * (c - x0) / (x1 - x0)
        return float(COST_MAX_SCORE)

    info = {"월세상한": rent_cap, "보증금상한": dep_cap, "후보수": len(pool),
            "경계값_10_90": [round(x, 2) for x in cuts], "최고": round(costs[-1], 2)}
    if min_pool is not None:
        info.update(최소후보=min_pool, 경계값_기준="대구 전체" if small else "후보")
    return {k: score(c) for k, c in pool.items()}, info


# ------------------------------------------------------------------ 가성비 v3 (신은혜 11-23 기준, 스코어링 인자 검증/가성비/)
VALUE_V3_BP = [(0.5, 100), (1.0, 50), (1.5, 25), (1.75, 0)]
VALUE_V3_AGE = [10, 15, 20, 25, 30]          # 연식 6구간 경계(년): 10 미만 / 10~15 / … / 30 이상
VALUE_V3_AREA = [33, 66, 99, 132]            # 면적 5구간 경계(㎡, 전용)
VALUE_V3_UNKNOWN_FLOOR = ("전체층", "기타(저/중/고/전체층)")
VALUE_V3_CHECK = {"2658788057": "1층 2개 호실 + 2층 묶음 가격인데 면적은 한 호실", "2658789341": "위 매물과 같은 묶음의 다른 호실"}
# 비교 순서: (지역, 층, 연식, 면적) 중 무엇을 맞추는지. 지역 "동" = 구+법정동, "구", "대구"
VALUE_V3_STEPS = {"지상": [("동", 1, 1, 1), ("동", 1, 1, 0), ("구", 1, 1, 1), ("구", 1, 1, 0), ("구", 0, 1, 0), ("구", 0, 0, 0)],
                  "지하": [("동", 1, 1, 1), ("동", 1, 1, 0), ("구", 1, 1, 1), ("구", 1, 1, 0), ("대구", 1, 1, 1), ("대구", 1, 1, 0),
                          ("구", 1, 0, 0), ("대구", 1, 0, 0)]}


def approval_date(s):
    """사용승인일: YYYY-MM-DD, 연월만(YYYYMM) → 그달 1일, 연도만(YYYY) → 7월 1일, 그 밖 None"""
    s = (s or "").strip()
    try:
        if len(s) == 10:
            return date.fromisoformat(s)
        if len(s) == 6 and s.isdigit():
            return date(int(s[:4]), int(s[4:]), 1)
        if len(s) == 4 and s.isdigit():
            return date(int(s), 7, 1)
    except ValueError:
        return None
    return None


def value_floor_band(L):
    """층 4구간(0 1층 · 1 2층 · 2 3층 이상 · 3 지하). 전체층·기타는 건물 층수 1~N층의 중앙값(0.5는 올림)."""
    b = floor_band(L["층"])
    if b is None and L["층"].strip() in VALUE_V3_UNKNOWN_FLOOR:
        m = re.match(r"^(\d+)", L["전체층"] or "")
        if m:
            n = math.ceil((int(m.group(1)) + 1) / 2)
            b = 0 if n == 1 else (1 if n == 2 else 2)
    return b


def _bin(x, edges):
    return None if x is None else sum(1 for e in edges if x >= e)


def _dist_m(a, b):
    lon1, lat1, lon2, lat2 = map(math.radians, (num(a["경도"]), num(a["위도"]), num(b["경도"]), num(b["위도"])))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(h))


def value_duplicates(listings):
    """같은 매물 쌍: 구·동·층·전용면적·보증금·월세가 같고, 좌표 100m 이내 + 사용승인일 62일 이내
    (좌표가 없으면 사용승인일이 같음). 남기는 쪽: 빈칸 아닌 칸이 많은 쪽 → 확인일이 늦은 쪽 → 매물번호가 큰 쪽.
    반환: {뺀 매물번호: 남긴 매물번호}"""
    by = {}
    for L in listings:
        by.setdefault((L["구"], L["법정동"], L["층"], L["전용면적"], L["보증금"], L["월세"]), []).append(L)
    drop = {}
    rank = lambda L: (sum(1 for v in L.values() if (v or "").strip()), L["확인일"], int(L["매물번호"]))
    for grp in by.values():
        for i, a in enumerate(grp):
            for b in grp[i + 1:]:
                da, db = approval_date(a["사용승인일"]), approval_date(b["사용승인일"])
                if has_coord(a) and has_coord(b):
                    same = _dist_m(a, b) <= 100 and da and db and abs((da - db).days) <= 62
                else:
                    same = da is not None and da == db
                if same:
                    keep, lose = (a, b) if rank(a) >= rank(b) else (b, a)
                    drop[lose["매물번호"]] = keep["매물번호"]
    return drop


def build_value_v3(listings):
    """가성비 v3. 반환: ({매물번호: {"가성비", "가성비_비율", "가성비_기준", "가성비_비교수"}}, 요약)"""
    drop = value_duplicates(listings)
    info = {}
    for L in listings:
        m, d, a = num(L["월세"]), num(L["보증금"]), num(L["전용면적"])
        if m is None or d is None or not a:
            continue
        ad = approval_date(L["사용승인일"])
        chk = date.fromisoformat(L["확인일"])
        age = None if ad is None else max(0.0, (chk - ad).days / 365.25)
        info[L["매물번호"]] = {"u": (m + d * DEPOSIT_RATE) / a, "gu": L["구"], "dong": (L["구"], L["법정동"]),
                               "fl": value_floor_band(L), "age": _bin(age, VALUE_V3_AGE), "area": _bin(a, VALUE_V3_AREA)}
    pool = {k: v for k, v in info.items() if k not in drop}
    out, stages = {}, {"지상": Counter(), "지하": Counter()}
    for k, v in pool.items():
        kind = "지하" if v["fl"] == 3 else "지상"
        res = None
        for si, (reg, use_fl, use_age, use_area) in enumerate(VALUE_V3_STEPS[kind]):
            def match(o):
                if (o["fl"] == 3) != (kind == "지하") and (kind == "지하" or use_fl):   # 지하는 지하끼리. 지상은 층 조건이 있을 때만 지상끼리
                    return False
                if reg == "동" and o["dong"] != v["dong"] or reg == "구" and o["gu"] != v["gu"]:
                    return False
                if use_fl and o["fl"] != v["fl"] or use_age and o["age"] != v["age"] or use_area and o["area"] != v["area"]:
                    return False
                return True
            if (use_fl and v["fl"] is None) or (use_age and v["age"] is None):
                continue
            cmp_ = [o["u"] for ko, o in pool.items() if ko != k and match(o)]
            if len(cmp_) >= VALUE_MIN_N:
                res = (v["u"] / median(cmp_), "%s%d" % (kind, si + 1), len(cmp_))
                break
        if res is None:
            out[k] = {"가성비": None, "가성비_비율": None, "가성비_기준": "비교 매물 부족", "가성비_비교수": 0}
            continue
        stages[kind][res[1]] += 1
        ratio, stage, n = res
        out[k] = {"가성비": None if k in VALUE_V3_CHECK else interp(VALUE_V3_BP, ratio), "가성비_비율": round(ratio, 3),
                  "가성비_기준": "확인필요" if k in VALUE_V3_CHECK else stage, "가성비_비교수": n}
    for lose, keep in drop.items():           # 중복으로 뺀 매물은 남긴 쪽 값을 그대로 씀
        if keep in out:
            out[lose] = dict(out[keep], 가성비_기준=out[keep]["가성비_기준"] + "(중복)")
    summary = {"계산대상": len(pool), "중복제외": len(drop), "단계별": {k: dict(sorted(c.items())) for k, c in stages.items()},
               "확인필요": list(VALUE_V3_CHECK)}
    return out, summary


def floor_band(s):
    s = (s or "").replace(" ", "")
    if s.startswith("지하"):
        return 3
    m = re.match(r"^(\d+)층$", s)
    if not m:
        return None
    n = int(m.group(1))
    return 0 if n == 1 else (1 if n == 2 else 2)


# ------------------------------------------------------------------ 업종 분류 (classify_use.py v2)
def classify_listing(L):
    """추천용도·특징 → 대분류 집합, 다용도 여부, 세부 업종.  세부 업종은 추천용도 칸에서 걸린 말을 먼저 쓴다."""
    rc, _, rm, _, _ = cu.classify(L["추천용도"])
    rw = dict(cu.classify.words)
    fc, _, fm, _, _ = cu.classify(L["특징"], is_feature=True)
    fw = dict(cu.classify.words)
    cats = rc | fc
    subs = {c: cu.sub_labels(c, rw[c] if c in rc else fw[c]) for c in cu.SPLIT if c in cats}
    return {"cats": cats, "multi": bool(rm or fm), "subs": subs}


def _bb_loglik(c, n, a, b):
    """베타-이항 주변 로그우도 (이항계수 상수항 제외)."""
    return (math.lgamma(c + a) + math.lgamma(n - c + b) - math.lgamma(n + a + b)
            + math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b))


def shrink_tables(bins, members, nb):
    """수축 선택비. bins: {매물번호: 구간 번호(0..nb-1)}, members: {업종 키: 매물번호 목록}.
    구간마다 m을 대분류 8개의 베타-이항 주변우도 최대로 정하고(경험적 베이즈), 대분류는 전체 비율 쪽으로,
    세부 업종은 소속 대분류의 수축 비율 쪽으로 당긴다. 반환: ({키: 선택비' 목록}, m 목록, 전체 비율, {키: 개수})"""
    allc = Counter(bins.values())
    N = sum(allc[j] for j in range(nb))
    pi = [allc[j] / N for j in range(nb)]
    cnt = {k: [Counter(bins[x] for x in ids if x in bins)[j] for j in range(nb)] for k, ids in members.items()}
    m = []
    for j in range(nb):
        ll = {mm: sum(_bb_loglik(cnt[c][j], sum(cnt[c]), mm * pi[j], mm * (1 - pi[j])) for c in CATS) for mm in SHRINK_GRID}
        m.append(max(ll, key=ll.get))

    def shrink(c, prior):
        n = sum(c)
        q = [(x + m[j] * pr) / (n + m[j]) for j, (x, pr) in enumerate(zip(c, prior))]
        t = sum(q)
        return [x / t for x in q]

    share = {c: shrink(cnt[c], pi) for c in CATS}
    for k in members:
        if SUB_SEP in k:
            share[k] = shrink(cnt[k], share[k.split(SUB_SEP)[0]])
    return {k: [q / p for q, p in zip(share[k], pi)] for k in members}, m, pi, cnt


def area_bin(a, cuts):
    for i, c in enumerate(cuts):
        if a <= c:
            return i
    return len(cuts)


def build_basis(listings, use):
    """대분류 8개 + 세부 업종 10개의 층 점수표·면적 점수 곡선 (주어진 매물만으로 계산: 교차검증에서도 그대로 씀).
    "_rule" 키에 수축 세기(m)·면적 구간 경계를 함께 담는다."""
    ids = [L["매물번호"] for L in listings]
    members = {c: [k for k in ids if c in use[k]["cats"]] for c in CATS}
    for c, (b, a, _) in cu.SPLIT.items():
        for sub in (b, a):
            members[c + SUB_SEP + sub] = [k for k in ids if sub in use[k]["subs"].get(c, [])]
    byid = {L["매물번호"]: L for L in listings}
    # 층
    fband = {k: floor_band(byid[k]["층"]) for k in ids}
    fsr, fm, fpi, fcnt = shrink_tables({k: v for k, v in fband.items() if v is not None}, members, 4)
    # 면적
    area = {k: num(byid[k]["전용면적"]) for k in ids}
    srt = sorted(v for v in area.values() if v)
    cuts = [quantile(srt, q) for q in AREA_QS]
    abin = {k: area_bin(v, cuts) for k, v in area.items() if v}
    nb = len(cuts) + 1
    asr, am, api, _ = shrink_tables(abin, members, nb)
    centers = [median([math.log(area[k]) for k in abin if abin[k] == j]) for j in range(nb)]
    basis = {}
    for k, ks in members.items():
        group = [byid[x] for x in ks]
        d = cu.dist(group)
        chi, p = cu.floor_test(group, listings)
        f, a = fsr[k], asr[k]
        table = [round(100 * x / max(f)) for x in f]
        basis[k] = {"floor": table, "floor_ref": table, "floor_used": True, "floor_sr": [round(x, 3) for x in f], "floor_n": fcnt[k],
                    "area_curve": {"log면적": [round(x, 4) for x in centers], "점수": [round(100 * x / max(a), 1) for x in a]},
                    "area": d["면적중앙값"], "n": d["n"], "chi2": chi, "p": p}
    basis["_rule"] = {"floor_m": dict(zip(FLOOR_BANDS, fm)), "floor_pi": dict(zip(FLOOR_BANDS, [round(x, 4) for x in fpi])),
                      "area_cuts": [round(x, 1) for x in cuts], "area_m": am, "area_pi": [round(x, 4) for x in api]}
    return basis


def area_score(area, curve):
    """면적 적합도 (희망 면적 없음): 면적 구간 가운데 사이를 log 면적으로 선형 보간."""
    if not area or not curve:
        return None
    return interp(list(zip(curve["log면적"], curve["점수"])), math.log(area))


def area_ok(area, amin=None, amax=None):
    """면적 조건 (희망 면적 있음). 조건이 없으면 True. 면적이 없으면 조건을 확인할 수 없어 False."""
    if amin is None and amax is None:
        return True
    if not area:
        return False
    return (amin is None or area >= amin) and (amax is None or area <= amax)


# ------------------------------------------------------------------ 공통 인자 (업종과 무관)
def common_factors(L, value_ref, u):
    f = {}
    rent = num(L["월세"])
    area = num(L["전용면적"])
    # 가성비
    if value_ref.get("v3") is not None:
        f.update(value_ref["v3"].get(L["매물번호"], {"가성비": None, "가성비_비율": None, "가성비_기준": "값 없음", "가성비_비교수": 0}))
    elif rent and area:
        key_d = (L["구"], L["법정동"], L["층"].startswith("1층"))
        key_g = (L["구"], L["층"].startswith("1층"))
        ref = value_ref["dong"].get(key_d) or value_ref["gu"].get(key_g)
        f["가성비_비율"] = round((rent / area) / ref, 3) if ref else None
        f["가성비"] = interp(BP["가성비"], f["가성비_비율"]) if ref else None
        f["가성비_기준"] = "동·층대" if key_d in value_ref["dong"] else "구·층대"
    else:
        f["가성비"] = None
    # 임대료 부담+보증금은 후보(예산)마다 달라서 make_cost_scorer에서 계산한다. 여기서는 환산값과 표시용 정보만.
    f["환산월임대료"] = converted_rent(L)
    # 무권리: 점수에서 뺌(2026-11-17). 정보로만 남김
    f["무권리"] = bool(re.search(r"무권리|無권리|권리금\s*없", (L["특징"] or "") + " " + (L["추천용도"] or "")))
    # 건물 연식
    if FORMULA == "v3":   # 12/1 점검 수정: 가성비 v3와 같은 날짜 읽기(연월 → 1일, 연도만 → 7월 1일), 기준일보다 뒤면 0년(가성비와 같음)
        ad = approval_date(L["사용승인일"])
        f["건물연식"] = interp(BP["건물연식"], max(0.0, (TODAY - ad).days / 365.25)) if ad else None
    else:
        try:
            y = (TODAY - date.fromisoformat(L["사용승인일"])).days / 365.25
            f["건물연식"] = interp(BP["건물연식"], y)
        except ValueError:
            f["건물연식"] = None
    # 교통: 버스만 여기서. 지하철은 대경선 포함 역 거리(입지인자_v2.csv)라 score_listing에서 계산 (의료는 업종별 곡선)
    f["버스"] = interp(BP["버스"], num(L["정류소거리_m"]))
    # 업종 신호 (용도 일치도용) — classify_use.py v2
    f["_hits"] = {c: c in u["cats"] for c in CATS}
    f["_multi"] = u["multi"]
    f["_area"] = area
    f["_band"] = floor_band(L["층"])
    f["관리비미기재"] = not (L["관리비"] or "").strip()
    return f


def use_match(cf, cat):
    if FORMULA == "v3":
        if cf["_hits"][cat]:
            return USE_SCORE_V3["명시"], "명시"
        return (USE_SCORE_V3["다용도"], "다용도") if cf["_multi"] else (USE_SCORE_V3["그 밖"], "그 밖")
    if cf["_hits"][cat]:
        return USE_SCORE["명시"], "명시"
    if cf["_multi"]:
        return USE_SCORE["다용도"], "다용도"
    if any(cf["_hits"].values()):
        return USE_SCORE["타업종만"], "타업종만"
    return USE_SCORE["신호없음"], "신호없음"


def area_fit(area, target):
    """11-25 이전 면적 적합도 (목표 대비 비대칭 구간). 엔진 점수에는 쓰지 않음, 검토 스크립트 재현용."""
    if not area or not target:
        return None
    d = (area - target) / target
    return interp(LEGACY["면적_넓음"], d) if d >= 0 else interp(LEGACY["면적_좁음"], -d)


def wavg(pairs):
    pairs = [(w, v) for w, v in pairs if v is not None and w > 0]
    tw = sum(w for w, _ in pairs)
    return (sum(w * v for w, v in pairs) / tw, tw) if tw else (None, 0)


def location_factor(loc, cat, name):
    """입지 인자 점수. loc = 입지인자_v2.csv 한 줄(좌표 없으면 None). 업종 맞춤 곡선이 있으면 그것, 아니면 공통 곡선."""
    if not loc:
        return None
    col, curve = LOC_SPEC.get(cat, {}).get(name, (LOC_COL[name], BP[name]))
    return interp(curve, num(loc.get(col)))


def load_loc():
    """입지인자_v2.csv → {매물번호: 줄}. 없으면 location_factors_v2.py를 먼저 돌려야 함."""
    if not os.path.exists(LOC_CSV):
        raise SystemExit("입지인자_v2.csv 없음: py -I data/scripts/location_factors_v2.py 를 먼저 실행")
    return {r["매물번호"]: r for r in csv.DictReader(open(LOC_CSV, encoding="utf-8-sig", newline=""))}


def load_ext_loc():
    """검토 스크립트용: 외부인자_v1.csv 줄(11-30 이전 활성도·배후 수요 열) 위에 입지인자_v2.csv 열을 합침. 열 이름은 겹치지 않음."""
    out = {r["매물번호"]: dict(r) for r in csv.DictReader(open(EXT_CSV, encoding="utf-8-sig", newline=""))}
    for k, r in load_loc().items():
        out.setdefault(k, {}).update(r)
    return out


def score_listing(cf, loc, bld, key, basis, cost=None, want=None):
    """key는 대분류("식음료") 또는 세부 업종("식음료>배달전문").
    세부 업종은 층 점수표와 면적 점수 곡선만 다르고 나머지 인자는 대분류 것을 쓴다.
    cost는 make_cost_scorer가 준 이 매물의 임대료 부담+보증금 점수(후보 밖이면 None).
    want는 면적 조건(희망 면적)이 있는지. 있으면 면적 적합도를 비운다(조건 미달 매물은 main에서 추천 제외)."""
    cat = key.split(SUB_SEP)[0]
    p, b = PRESET[cat], basis[key]
    fac = {}
    fac["임대료보증금"] = cost
    fac["가성비"] = cf["가성비"]
    fac["층"] = b["floor"][cf["_band"]] if cf["_band"] is not None else None
    fac["면적적합도"] = None if want else area_score(cf["_area"], b["area_curve"])
    fac["건물연식"] = cf["건물연식"]
    sw, bw = p["subway"], 1 - p["subway"]
    fac["교통"], _ = wavg([(sw, location_factor(loc, cat, "지하철")), (bw, cf["버스"])])
    fac["상권활성도"] = location_factor(loc, cat, "상권활성도")
    fac["배후수요"] = location_factor(loc, cat, "배후수요")
    fac["용도일치도"], _ = use_match(cf, cat)
    if bld and bld.get("매칭신뢰도") != "확인필요":
        fac["건물용도"] = num(bld.get("용도적합_" + cat))
    else:   # v3(D7): 확인필요 매물은 main에서 넣은 추정값, v2는 빈칸
        fac["건물용도"] = num(bld.get("용도추정_" + cat)) if bld else None

    groups, used = {}, 0.0
    for gi, g in enumerate(GROUPS):
        gs, _ = wavg([(w, fac[n]) for w, n in zip(p["s"][g], FACTORS[g])])
        groups[g] = gs
    total, tw = wavg([(p["g"][gi], groups[g]) for gi, g in enumerate(GROUPS)])
    # 데이터 반영률: 100점 배점 중 실제 값이 있어 계산에 들어간 배점의 합
    for gi, g in enumerate(GROUPS):
        for w, n in zip(p["s"][g], FACTORS[g]):
            if fac[n] is not None:
                used += p["g"][gi] * w / 100
    return total, groups, fac, used


# ------------------------------------------------------------------ main
S_DEFAULT_PRESET = {c: {g: list(PRESET[c]["s"][g]) for g in ("비용", "업종적합")} for c in CATS}   # v2 그룹 안 비중 (되돌리기용)
BP_V2_SAVED = {k: list(BP[k]) for k in BP_V3}


def set_formula(name):
    """산식 고르기. "v3" = 11-30 산식 기준본(12/1부터 명령 실행 기본), "v2" = 점수_v2 재현. 출력 파일 이름도 점수_<name>.*
    모듈 상수(FORMULA = "v2", PRESET)는 v2 값 그대로라, 다른 스크립트가 import해서 쓸 때는 set_formula("v3")를 불러야 v3가 된다."""
    global FORMULA, VERSION
    if name not in ("v2", "v3"):
        raise SystemExit("--formula 는 v2 또는 v3")
    FORMULA = VERSION = name
    cu.set_ruleset(name)
    for c in CATS:   # v2 값으로 먼저 되돌림 (한 실행에서 v3 → v2로 바꿔도 v2가 되도록)
        PRESET[c]["s"] = dict(PRESET[c]["s"], **{g: list(S_DEFAULT_PRESET[c][g]) for g in S_DEFAULT_PRESET[c]})
    BP.update({k: list(v) for k, v in BP_V2_SAVED.items()})
    if name == "v3":   # D2: 비용 · 업종 적합 그룹 안 비중, 12/1 상권 곡선
        for c in CATS:
            PRESET[c]["s"] = dict(PRESET[c]["s"], **{g: S_V3[g][c] for g in S_V3})
        BP.update({k: list(v) for k, v in BP_V3.items()})


def impute_building(bld):
    """D7 (v3): 확인필요 매물에 용도추정_<업종> 값을 넣는다. 반환: 채움 기준 요약."""
    sure = [b for b in bld.values() if b.get("매칭신뢰도") in ("높음", "보통") and b.get("용도적합_" + CATS[0])]
    by_use = {}
    for b in sure:
        by_use.setdefault(b.get("대장_주용도", ""), []).append(b)
    allmed = {c: median([num(b["용도적합_" + c]) for b in sure]) for c in CATS}
    med = {u: {c: median([num(b["용도적합_" + c]) for b in v]) for c in CATS}
           for u, v in by_use.items() if u and len(v) >= BLD_IMPUTE_MIN_N}
    n = {"같은주용도": 0, "업종전체": 0}
    for b in bld.values():
        if b.get("매칭신뢰도") != "확인필요":
            continue
        m = med.get(b.get("대장_주용도", ""))
        n["같은주용도" if m else "업종전체"] += 1
        for c in CATS:
            b["용도추정_" + c] = (m or allmed)[c]
    return {"확인필요_채움": n, "업종전체_중앙값": allmed, "주용도별_중앙값": med, "최소건수": BLD_IMPUTE_MIN_N}


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    args = sys.argv[1:]
    arg = lambda *names: next((float(args[args.index(n) + 1]) for n in names if n in args), None)
    rent_cap, dep_cap = arg("--rent", "--budget"), arg("--deposit")
    amin, amax = arg("--min-area", "--want"), arg("--max-area")
    want = amin is not None or amax is not None
    set_formula(args[args.index("--formula") + 1] if "--formula" in args else "v3")   # 12/1: 기본 v3
    v3 = FORMULA == "v3"
    bld_csv = BLD_CSV_V3 if v3 else BLD_CSV

    with open(LISTING_CSV, encoding="utf-8-sig", newline="") as f:
        listings = list(csv.DictReader(f))
    ext = load_loc()
    bld = {r["매물번호"]: r for r in csv.DictReader(open(bld_csv, encoding="utf-8-sig", newline=""))} if os.path.exists(bld_csv) else {}
    if v3 and not bld:
        raise SystemExit("건물용도_v2.csv 없음: py data/scripts/building_use.py 를 먼저 실행")
    bld_impute = impute_building(bld) if v3 else None

    use = {L["매물번호"]: classify_listing(L) for L in listings}
    basis = build_basis(listings, use)
    rule = basis.pop("_rule")
    SUBS = [k for k in basis if SUB_SEP in k]
    KEYS = CATS + SUBS

    # 가성비 기준: 같은 법정동·층대(1층/그 외) 중앙값(표본 10건 이상), 아니면 같은 구·층대
    groups_d, groups_g = {}, {}
    for L in listings:
        r, a = num(L["월세"]), num(L["전용면적"])
        if r and a:
            u = r / a
            groups_d.setdefault((L["구"], L["법정동"], L["층"].startswith("1층")), []).append(u)
            groups_g.setdefault((L["구"], L["층"].startswith("1층")), []).append(u)
    value_ref = {"dong": {k: median(v) for k, v in groups_d.items() if len(v) >= VALUE_MIN_N},
                 "gu": {k: median(v) for k, v in groups_g.items()}}
    value_info = None
    if v3:
        value_ref["v3"], value_info = build_value_v3(listings)

    cost_score, cost_info = make_cost_scorer(listings, rent_cap, dep_cap, COST_MIN_POOL_V3 if v3 else None)

    rows, by_cat = [], {k: [] for k in KEYS}
    area_out = budget_out = 0
    for L in listings:
        u = use[L["매물번호"]]
        cf = common_factors(L, value_ref, u)
        e, b = ext.get(L["매물번호"]), bld.get(L["매물번호"])
        cost = cost_score.get(L["매물번호"])
        coord = has_coord(L)
        aok = area_ok(cf["_area"], amin, amax)
        area_out += not aok
        # v3: 월세 · 보증금 상한을 넣으면 넘는 매물(후보 밖)은 순위에서 뺀다 (합치는 순서 3단계, 11-30 방향 확정)
        if v3 and (rent_cap is not None or dep_cap is not None) and L["매물번호"] not in cost_score:
            aok = False
            budget_out += 1
        row = {"매물번호": L["매물번호"], "구": L["구"], "법정동": L["법정동"], "층": L["층"],
               "전용면적": L["전용면적"], "보증금": L["보증금"], "월세": L["월세"],
               "환산월임대료": rnd(cf["환산월임대료"]), "임대료보증금": rnd(cost),
               "가성비": rnd(cf["가성비"]), "가성비_비율": cf.get("가성비_비율"),
               **({"가성비_기준": cf.get("가성비_기준"), "가성비_비교수": cf.get("가성비_비교수")} if v3 else {}),
               "건물연식": rnd(cf["건물연식"]), "지하철": rnd(location_factor(e, "", "지하철")), "버스": rnd(cf["버스"]),
               "무권리": cf["무권리"], "관리비미기재": cf["관리비미기재"],
               "건물매칭": (b or {}).get("매칭방법", ""), "건물매칭신뢰도": (b or {}).get("매칭신뢰도", ""),
               **({"건물용도_추정": bool(b) and b.get("매칭신뢰도") == "확인필요"} if v3 else {}),
               "분류_업종": "|".join(c for c in CATS if c in u["cats"]), "분류_다용도": u["multi"],
               # 세부 업종 말이 적힌 매물 표시용 (점수에는 쓰지 않음)
               "분류_세부업종": "|".join(c + SUB_SEP + s for c in cu.SPLIT for s in u["subs"].get(c, []))}
        for c in CATS:
            total, groups, fac, used = score_listing(cf, e, b, c, basis, cost, want)
            row["총점_" + c] = rnd(total)
            for g in GROUPS:
                row["%s_%s" % (g, c)] = rnd(groups[g])
            for n in ("층", "면적적합도", "교통", "상권활성도", "배후수요", "용도일치도", "건물용도"):
                row["%s_%s" % (n, c)] = rnd(fac[n])
            row["반영률_" + c] = round(used, 1)
            ok = recommendable(used, coord) and aok
            row["추천대상_" + c] = total is not None and ok
            by_cat[c].append((total if ok else None, L["매물번호"], used, L["구"]))
        # 세부 업종: 대분류와 다른 값(공간 그룹)만 적는다
        for k in SUBS:
            total, groups, fac, used = score_listing(cf, e, b, k, basis, cost, want)
            row["총점_" + k] = rnd(total)
            row["공간_" + k] = rnd(groups["공간"])
            row["층_" + k] = rnd(fac["층"])
            row["면적적합도_" + k] = rnd(fac["면적적합도"])
            row["반영률_" + k] = round(used, 1)
            ok = recommendable(used, coord) and aok
            row["추천대상_" + k] = total is not None and ok
            by_cat[k].append((total if ok else None, L["매물번호"], used, L["구"]))
        rows.append(row)

    fields = list(rows[0].keys())
    with open(os.path.join(OUT, "점수_%s.csv" % VERSION), "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    preset_out = {c: dict(PRESET[c], floor=basis[c]["floor"], area=basis[c]["area"], area_curve=basis[c]["area_curve"]) for c in CATS}
    with open(os.path.join(OUT, "점수_%s_config.json" % VERSION), "w", encoding="utf-8") as f:
        json.dump({"version": VERSION, "groups": GROUPS, "factors": FACTORS, "preset": preset_out,
                   "sub": {k: {"floor": basis[k]["floor"], "area": basis[k]["area"], "area_curve": basis[k]["area_curve"]} for k in SUBS},
                   "basis": basis,
                   "floor_rule": {"식": "100 × 수축 선택비 ÷ 업종 최대 (1층 · 2층 · 3층 이상 · 지하)", "하한": 0,
                                  "하한_상태": "없음 (D5, 2026-11-24: 하한 40은 층 비중을 줄이는 것과 같은 효과라 비중(D1)으로 정함)",
                                  "표본": "추천용도 + 특징 합계",
                                  "수축": "구간별 베타-이항 경험적 베이즈. 대분류 → 전체 비율, 세부 업종 → 대분류 수축 비율",
                                  "m": rule["floor_m"], "전체비율": rule["floor_pi"],
                                  "층인자_제외": "없음 (p ≥ 0.05 절벽 제거, 수축으로 대신)",
                                  "지하": "수축 선택비 (일괄 40 폐지, 매물이 적어 평균 쪽으로 당겨짐)", "지하_보류": []},
                   "area_rule": {"희망면적_없음": "면적 11구간 수축 선택비, 100 × 선택비' ÷ 업종 최대, 구간 가운데 사이 log 면적 선형 보간",
                                 "구간경계_㎡": rule["area_cuts"], "m": rule["area_m"], "전체비율": rule["area_pi"],
                                 "희망면적_있음": "최소 면적 미만(·최대 면적 초과)은 추천 제외, 통과 매물은 면적 적합도 비움(공간 그룹 안 재분배)"},
                   "space_weight_before": SPACE_W_BEFORE,
                   "classifier": "classify_use.py (v2)", "sub_sep": SUB_SEP,
                   "breakpoints": BP, "loc_col": LOC_COL, "loc_spec": LOC_SPEC, "loc_weight_before": LOC_W_BEFORE,
                   "subway_before": SUBWAY_BEFORE, "loc_legacy": LOC_LEGACY, "cost_rule": COST_RULE, "cost_pool": cost_info, "use_score": USE_SCORE, "value_min_n": VALUE_MIN_N,
                   "min_coverage": MIN_COVERAGE, "require_coord": REQUIRE_COORD,
                   "rent_cap": rent_cap, "deposit_cap": dep_cap, "min_area": amin, "max_area": amax,
                   **({"formula": FORMULA_V3, "use_score_v3": USE_SCORE_V3, "cost_min_pool": COST_MIN_POOL_V3,
                       "value_v3": {"breakpoints": VALUE_V3_BP, "연식경계": VALUE_V3_AGE, "면적경계": VALUE_V3_AREA,
                                    "단계": VALUE_V3_STEPS, "확인필요": VALUE_V3_CHECK, "요약": value_info},
                       "group_inner_v3": S_V3, "building_impute": bld_impute,
                       "building_csv": os.path.basename(bld_csv)} if v3 else {})}, f, ensure_ascii=False, indent=1)

    # ---------------- 검사
    report = {"version": VERSION, "rent_cap": rent_cap, "deposit_cap": dep_cap, "min_area": amin, "max_area": amax,
              "면적조건_미달_제외": area_out, **({"예산밖_제외": budget_out} if v3 else {}), "임대료보증금_후보": cost_info, "매물수": len(listings),
              "건물용도_매칭매물수": sum(1 for b in bld.values() if b.get("용도적합_식음료")),
              "용도일치도_판정": {c: count([use_match(common_factors(L, value_ref, use[L["매물번호"]]), c)[1] for L in listings]) for c in CATS},
              "층인자_제외": [k for k in KEYS if not basis[k]["floor_used"]],
              **({"formula": FORMULA, "가성비_v3": value_info,
                  "건물용도_확인필요": sum(1 for b in bld.values() if b.get("매칭신뢰도") == "확인필요"),
                  "건물용도_추정채움": bld_impute["확인필요_채움"]} if v3 else {}),
              "업종별": {}, "상위10_겹침": {}}
    tops = {}
    for c in KEYS:
        vals = sorted(t for t, *_ in by_cat[c] if t is not None)
        uses = sorted(u for _, _, u, _ in by_cat[c])
        top = sorted([x for x in by_cat[c] if x[0] is not None], key=lambda x: -x[0])
        tops[c] = [x[1] for x in top[:10]]
        report["업종별"][c] = {"p10": q(vals, .1), "p50": q(vals, .5), "p90": q(vals, .9), "max": round(vals[-1], 1),
                             "반영률_중앙값": q(uses, .5), "반영률_p10": q(uses, .1),
                             "추천대상수": len(vals), "데이터부족_제외수": len(by_cat[c]) - len(vals),
                             "상위10_구": count([x[3] for x in top[:10]])}
    for i, a in enumerate(CATS):
        for b2 in CATS[i + 1:]:
            report["상위10_겹침"]["%s·%s" % (a, b2)] = len(set(tops[a]) & set(tops[b2]))
    # 세부 업종 쌍(같은 대분류 안)의 상위 10개 겹침: 나눈 효과가 있는지
    report["세부업종_상위10_겹침"] = {c: len(set(tops[c + SUB_SEP + b]) & set(tops[c + SUB_SEP + a])) for c, (b, a, _) in cu.SPLIT.items()}
    # 구 단위로 필터했을 때(사용자가 구를 고른 상황)의 겹침 평균
    by_gu = {}
    for g in sorted({L["구"] for L in listings}):
        t = {}
        for c in CATS:
            t[c] = set(x[1] for x in sorted([x for x in by_cat[c] if x[0] is not None and x[3] == g], key=lambda x: -x[0])[:10])
        pairs = [(len(t[a] & t[b2]), "%s·%s" % (a, b2)) for i, a in enumerate(CATS) for b2 in CATS[i + 1:]]
        mx = max(pairs)
        by_gu[g] = {"평균겹침": round(sum(p for p, _ in pairs) / len(pairs), 2), "최대겹침": mx[0],
                    "최대겹침_업종쌍": [n for p, n in pairs if p == mx[0]]}
    report["구별_상위10_겹침"] = by_gu
    over = {k: v for k, v in report["상위10_겹침"].items() if v >= 8}
    report["경고_겹침80퍼센트이상"] = over
    with open(os.path.join(OUT, "점수_%s_검사.json" % VERSION), "w", encoding="utf-8") as f:
        json.dump(report, f, ensure_ascii=False, indent=1)
    print(json.dumps(report, ensure_ascii=False, indent=1))


def rnd(v):
    return None if v is None else round(v, 1)


def q(s, p):
    return round(s[int((len(s) - 1) * p)], 1) if s else None


def count(xs):
    d = {}
    for x in xs:
        d[x] = d.get(x, 0) + 1
    return dict(sorted(d.items(), key=lambda kv: -kv[1]))


if __name__ == "__main__":
    sys.exit(main())
