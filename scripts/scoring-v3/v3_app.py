"""스코어링 v3 엔진을 앱 매물 파일(Aside CSV)에 돌려 DB에 넣을 점수 묶음을 만든다.

엔진(scoring_engine.py, 권혜림 브랜치 data/scripts)은 고치지 않고 그대로 불러 쓴다. 바꾸는 것은 입력·출력 경로뿐이다.
  - 층·면적 점수표(basis): v3 기준 매물(2,717건)로 만든 값을 고정해서 쓴다(매물이 바뀌어도 v3 기준 그대로).
  - 임대료·가성비: 엔진 설계대로 이번 매물들끼리 비교한다.
  - 입지(지하철·상가 수·인구): location_factors_v2.py 그대로 이번 매물 좌표로 다시 잰다.
  - 버스: 파일의 정류소거리_m, 비어 있으면 대구_버스정류장.csv에서 가장 가까운 정류장 거리(m).
  - 건물 용도: 기준 매물에 건축물대장 판정이 있으면 그 값, 없으면 매물의 건축물용도로 엔진 D7 규칙(같은 주용도 중앙값,
    없으면 업종 전체 중앙값)을 적용하고 '추정'으로 표시한다.

실행
  python3 -I scripts/scoring-v3/v3_app.py --engine <권혜림 브랜치 폴더> --listings <Aside CSV> --out <출력 폴더>
  python3 -I scripts/scoring-v3/v3_app.py --engine <폴더> --check --out <출력 폴더>     # 기준 매물로 점수_v3.csv와 같은지 확인
출력
  <out>/점수_v3.csv (엔진 출력 그대로), <out>/v3_load_*.sql (DB에 넣는 SQL, 나눠진 파일), <out>/요약.json
"""
import copy
import csv
import json
import math
import os
import re
import sys

import numpy as np

CATS = ["식음료", "소매", "뷰티", "공연문화", "사무업무", "교육", "의료", "운동시설"]
# DB 항목 키 (엔진 인자 이름 → 키)
FACTOR_KEYS = [("임대료보증금", "rent_deposit"), ("가성비", "value"), ("층", "floor"), ("면적적합도", "area_fit"),
               ("건물연식", "age"), ("교통", "transit"), ("상권활성도", "commerce"), ("배후수요", "demand"),
               ("용도일치도", "use_fit"), ("건물용도", "building")]
GROUP_KEYS = [("비용", "cost"), ("공간", "space"), ("입지", "location"), ("업종적합", "fit")]
ALIASES = {"전용면적": ["전용면적(㎡)", "전용면적(m2)"], "공급면적": ["공급면적(㎡)", "공급면적(m2)"],
           "보증금": ["보증금(만원)"], "월세": ["월세(만원)"], "관리비": ["관리비(만원)"],
           "역거리_m": ["역거리", "역거리(m)"], "정류소거리_m": ["정류소거리", "정류장거리_m", "버스정류장거리_m"],
           "건축물용도": ["건축물 용도", "주용도"]}
NEEDED = ["구", "매물번호", "유형", "세부유형", "건물명", "거래유형", "법정동", "층", "전체층", "전용면적", "공급면적", "보증금", "월세",
          "관리비", "현재용도", "추천용도", "사용승인일", "노출시작일", "확인일", "특징", "합쳐진_매물수", "삭제된_매물번호",
          "경도", "위도", "역거리_m", "정류소거리_m", "링크", "건축물용도"]
CHUNK_BYTES = 700_000


def arg(name, default=None):
    a = sys.argv[1:]
    return a[a.index(name) + 1] if name in a else default


def load_engine(root):
    scripts = os.path.join(root, "data", "scripts")
    sys.path.insert(0, scripts)
    import scoring_engine as se  # noqa: E402
    import location_factors_v2 as lfv  # noqa: E402
    import location_subway_review as ls  # noqa: E402
    return se, lfv, ls


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def normalize(rows):
    """Aside 열 이름을 엔진 열 이름으로 맞추고, 빠진 열은 빈칸으로 채운다."""
    out = []
    for r in rows:
        r = {(k or "").strip(): (v or "").strip() for k, v in r.items()}
        for name, alts in ALIASES.items():
            if not r.get(name):
                for a in alts:
                    if r.get(a):
                        r[name] = r[a]
                        break
        for k in ("전용면적", "공급면적", "보증금", "월세", "관리비", "역거리_m", "정류소거리_m"):
            r[k] = re.sub(r"[,\s]", "", r.get(k, ""))
        out.append({k: r.get(k, "") for k in NEEDED})
    return out


def fill_bus(se, ls, rows, root):
    stops = read_csv(os.path.join(root, "data", "08.외부데이터", "08_교통좌표", "대구_버스정류장.csv"))
    pts = np.array([[float(s["위도"]), float(s["경도"])] for s in stops if s["위도"] and s["경도"]])
    need = [r for r in rows if not r["정류소거리_m"] and se.has_coord(r)]
    if need:
        d = ls.nearest_dist(np.array([se.num(r["위도"]) for r in need]), np.array([se.num(r["경도"]) for r in need]), pts)
        for r, v in zip(need, d):
            r["정류소거리_m"] = str(int(round(float(v))))
    return len(need)


def building_rows(root, rows):
    """기준 매물의 건축물대장 판정 + 새 매물은 건축물용도로 '확인필요'(엔진 D7 추정) 줄."""
    ref_path = os.path.join(root, "data", "09.스코어링", "건물용도_v2.csv")
    ref = read_csv(ref_path)
    fields = list(ref[0].keys())
    have = {r["매물번호"] for r in ref}
    added = 0
    for r in rows:
        if r["매물번호"] in have:
            continue
        use = re.sub(r"\s+", "", r.get("건축물용도", ""))
        row = {k: "" for k in fields}
        row.update({"매물번호": r["매물번호"], "구": r["구"], "법정동": r["법정동"], "층": r["층"], "전용면적": r["전용면적"],
                    "매칭방법": "앱_건축물용도", "대장_주용도": use, "매칭신뢰도": "확인필요"})
        ref.append(row)
        added += 1
    return fields, ref, added


def write_csv(path, fields, rows):
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)


def num(v):
    try:
        x = float(v)
        return None if math.isnan(x) else x
    except (TypeError, ValueError):
        return None


def r1(v):
    return None if v is None else round(v, 1)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    root = os.path.abspath(arg("--engine", "."))
    out = os.path.abspath(arg("--out", "v3_out"))
    check = "--check" in sys.argv
    os.makedirs(out, exist_ok=True)
    se, lfv, ls = load_engine(root)

    # 1. 층·면적 점수표를 v3 기준 매물로 고정
    se.set_formula("v3")
    ref_listings = read_csv(se.LISTING_CSV)
    ref_use = {L["매물번호"]: se.classify_listing(L) for L in ref_listings}
    frozen = se.build_basis(ref_listings, ref_use)
    se.build_basis = lambda listings, use: copy.deepcopy(frozen)

    # 2. 매물 파일
    if check:
        src = se.LISTING_CSV
        rows = read_csv(src)
        bus_filled = 0
        listing_csv = src
    else:
        rows = normalize(read_csv(arg("--listings")))
        seen, dup = set(), 0
        uniq = []
        for r in rows:
            if not r["매물번호"] or r["매물번호"] in seen:
                dup += 1
                continue
            seen.add(r["매물번호"])
            uniq.append(r)
        rows = uniq
        bus_filled = fill_bus(se, ls, rows, root)
        listing_csv = os.path.join(out, "매물_엔진입력.csv")
        write_csv(listing_csv, NEEDED, rows)

    # 3. 입지 측정값
    se.LISTING_CSV = listing_csv
    lfv.OUT_CSV = se.LOC_CSV = os.path.join(out, "입지인자_v2.csv")
    lfv.OUT_META = os.path.join(out, "입지인자_v2_meta.json")
    lfv.main()

    # 4. 건물 용도
    if check:
        se.BLD_CSV_V3 = os.path.join(root, "data", "09.스코어링", "건물용도_v2.csv")
        bld_added = 0
    else:
        fields, brows, bld_added = building_rows(root, rows)
        se.BLD_CSV_V3 = os.path.join(out, "건물용도_v2.csv")
        write_csv(se.BLD_CSV_V3, fields, brows)

    # 5. 엔진 실행 (출력은 out 폴더)
    se.OUT = out
    sys.argv = [sys.argv[0]]
    se.main()

    scores = read_csv(os.path.join(out, "점수_v3.csv"))
    summary = {"매물": len(scores), "버스거리_계산": bus_filled, "건물용도_새매물_추정": bld_added}
    if check:
        ref_scores = {r["매물번호"]: r for r in read_csv(os.path.join(root, "data", "09.스코어링", "점수_v3.csv"))}
        diff = sum(1 for r in scores for k, v in r.items() if ref_scores[r["매물번호"]].get(k) != v)
        summary["기준과_다른_칸"] = diff
        print(json.dumps(summary, ensure_ascii=False))
        return

    # 6. 업종별 지하철 점수(의료는 전용 곡선)와 DB용 묶음
    loc = {r["매물번호"]: r for r in read_csv(se.LOC_CSV)}
    packed = []
    for r in scores:
        e = loc.get(r["매물번호"])
        common = [r1(num(r["버스"])), 1 if r.get("건물용도_추정") == "True" else 0]
        per = []
        for c in CATS:
            subway = se.location_factor(e, c, "지하철") if e else None
            ok = r["추천대상_" + c] == "True"
            reason = None if ok else ("no_location" if not e else "low_coverage")
            per.append([r1(num(r["총점_" + c])) if ok else None] +
                       [r1(num(r["%s_%s" % (g, c)])) for g, _ in GROUP_KEYS] +
                       [r1(num(r.get("%s_%s" % (f, c), r.get(f)))) for f, _ in FACTOR_KEYS] +
                       [r1(subway), r1(num(r["반영률_" + c])), reason])
        packed.append([r["매물번호"], common, per])

    # 7. SQL 파일로 나누기 (SQL Editor에 붙여 넣기 좋은 크기)
    chunks, cur, size = [], [], 0
    for p in packed:
        s = json.dumps(p, ensure_ascii=False, separators=(",", ":"))
        if cur and size + len(s) > CHUNK_BYTES:
            chunks.append(cur)
            cur, size = [], 0
        cur.append(s)
        size += len(s) + 1
    if cur:
        chunks.append(cur)
    for i, ch in enumerate(chunks, 1):
        body = "[" + ",\n".join(ch) + "]"
        with open(os.path.join(out, "v3_load_%d.sql" % i), "w", encoding="utf-8") as f:
            f.write("-- 스코어링 v3 점수 넣기 %d/%d (매물 %d건). 시험·실서비스 같은 파일.\n" % (i, len(chunks), len(ch)))
            f.write("select public.scoring_v3_load($v3$%s$v3$::jsonb);\n" % body)
    summary["SQL파일"] = len(chunks)
    summary["업종별_점수있음"] = {c: sum(1 for p in packed if p[2][i][0] is not None) for i, c in enumerate(CATS)}
    json.dump(summary, open(os.path.join(out, "요약.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == "__main__":
    main()
