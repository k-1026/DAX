"""입지 인자 측정값 v2 (2026-11-30, 입지 보완 7단계 적용). v2 엔진(scoring_engine.py)이 읽는다.

입지 결정 D11~D15·D2 (09.스코어링/입지_작업기록_1126.md)에 필요한 매물별 측정값을 만든다.
점수 곡선은 엔진(scoring_engine.py BP·LOC_SPEC)에 있고, 이 파일은 측정값만 낸다.
외부인자_v1.csv는 v1 엔진(scoring_engine_v1.py)도 읽으므로 그대로 둔다.

측정값 (좌표 있는 매물)
  역거리_대경선포함_m  대구교통공사 1·2·3호선 + 대경선 역 중 가장 가까운 역까지 직선거리 (D11: 대경선 포함 결정 11-26)
  상가수_200m          반경 200m 안 전체 상가 수 (D14, 상가정보 2026-09, 자기 자신 포함 안 함 = 매물은 상가정보에 없음)
  인구20_49_300m · 인구6_18_300m · 종사자_300m   반경 300m 안 집계구 인구·종사자 합 (D15)
  버스는 매물 파일 정류소거리_m를 그대로 쓴다 (D12, 기준점 확인: 차이 중앙값 0m)

의료 지하철 업종별 곡선 (입지 공통 규칙 11-27)
  지하철거리_보완.json ③은 대경선을 뺀 역으로 만든 것이라, 같은 방법(상가정보 점포 역 거리 10분위 수축 선택비,
  100 × ÷ 최대, 구간 가운데 사이 선형 보간)을 대경선 포함 역으로 다시 계산해 meta에 남긴다. 엔진 LOC_SPEC과 같은지 확인용.

출력  09.스코어링/입지인자_v2.csv, 09.스코어링/입지인자_v2_meta.json
실행  py -I data/scripts/location_factors_v2.py
"""
import csv
import json
import os
import sys
from datetime import date

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import external_factors as ef  # noqa: E402
import location_activity_review as lar  # noqa: E402
import location_daegyeong_check as ldc  # noqa: E402
import location_demand_review as ldr  # noqa: E402
import location_subway_review as ls  # noqa: E402
import scoring_engine as se  # noqa: E402

OUT_CSV = os.path.join(se.OUT, "입지인자_v2.csv")
OUT_META = os.path.join(se.OUT, "입지인자_v2_meta.json")
POP_COLS = {"인구20_49_300m": "pop_20_49", "인구6_18_300m": "pop_6_18", "종사자_300m": "workers"}


def medical_subway_curve(S, both):
    """점포 역 거리(대경선 포함) 10분위 수축 선택비 → 의료 곡선 (x = 구간 가운데 m, 점수)."""
    lat = np.array([s[0] for s in S])
    lon = np.array([s[1] for s in S])
    lab = np.array([s[2] or "" for s in S], dtype=object)
    d = ls.nearest_dist(lat, lon, both)
    edges = list(np.quantile(d, [i / 10 for i in range(1, 10)]))
    b = ls.bins_of(d, edges)
    sr, m, pi, cnt = ls.shrunk_sr(b, lab, 10, se.CATS)
    centers = [float(np.median(d[b == j])) for j in range(10)]
    cur = ls.curve(sr["의료"], centers)
    return [(round(x), round(y)) for x, y in cur], {"구간경계_m": [round(float(e)) for e in edges],
                                                    "의료_선택비": [round(float(x), 3) for x in sr["의료"]],
                                                    "의료_점포수": int((lab == "의료").sum()), "점포수": len(S)}


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    listings = list(csv.DictReader(open(se.LISTING_CSV, encoding="utf-8-sig", newline="")))
    recs = [L for L in listings if se.has_coord(L)]
    lat = np.array([se.num(L["위도"]) for L in recs])
    lon = np.array([se.num(L["경도"]) for L in recs])

    metro, dk, M, Kd = ldc.station_rows()
    both = np.vstack([M, Kd])
    dsub = ls.nearest_dist(lat, lon, both)

    S, store_src = ls.store_rows()
    sx, sy = lar.proj(np.array([s[0] for s in S]), np.array([s[1] for s in S]))
    lx, ly = lar.proj(lat, lon)
    act = lar.counts_at(lx, ly, sx, sy, [200])[:, 0]

    pops = ef.load_population()
    pts, vals, _ = ef.build_oa_points(pops)
    W = np.array([[vals[p[2]][k] for k in ldr.KEYS] for p in pts])
    px, py = lar.proj(np.array([p[1] for p in pts]), np.array([p[0] for p in pts]))
    pop = ldr.sums_at(lx, ly, px, py, W, [300])[0]
    col = {k: pop[:, j] for j, k in enumerate(ldr.KEYS)}

    med_curve, med_info = medical_subway_curve(S, both)

    fields = ["매물번호", "역거리_대경선포함_m", "상가수_200m"] + list(POP_COLS)
    with open(OUT_CSV, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        for i, L in enumerate(recs):
            row = {"매물번호": L["매물번호"], "역거리_대경선포함_m": round(float(dsub[i]), 1), "상가수_200m": int(act[i])}
            for nm, k in POP_COLS.items():
                row[nm] = round(float(col[k][i]), 1)
            w.writerow(row)

    old = np.array([se.num(L["역거리_m"]) if se.num(L["역거리_m"]) is not None else np.nan for L in recs])
    meta = {"작성": str(date.today()), "매물수_좌표있음": len(recs), "매물수_전체": len(listings),
            "역": {"대구교통공사": len(metro), "대경선": len(dk), "파일": "08.외부데이터/08_교통좌표/대구_도시철도역.csv"},
            "상가정보": store_src, "인구": "주민등록 인구 2026-10-31 + SGIS 집계구(2024), external_factors.build_oa_points",
            "역거리_줄어든_매물(대경선)": int(np.nansum(old - dsub > 1)),
            "의료_지하철_곡선_대경선포함": med_curve, "의료_지하철_곡선_근거": med_info,
            "분포": {nm: {"p10": round(float(np.percentile(v, 10)), 1), "p50": round(float(np.percentile(v, 50)), 1),
                         "p90": round(float(np.percentile(v, 90)), 1)}
                    for nm, v in (("역거리_대경선포함_m", dsub), ("상가수_200m", act),
                                  *((nm, col[k]) for nm, k in POP_COLS.items()))}}
    json.dump(meta, open(OUT_META, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print("매물", len(recs), "/", len(listings))
    print("의료 지하철 곡선 (대경선 포함):", med_curve)
    print("의료 지하철 곡선 (대경선 제외, 11-26):", json.load(open(os.path.join(se.OUT, "지하철거리_보완.json"), encoding="utf-8"))["③선택비_10분위"]["의료"]["점수"])
    print(json.dumps(meta["분포"], ensure_ascii=False))


if __name__ == "__main__":
    main()
