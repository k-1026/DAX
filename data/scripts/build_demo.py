"""데모 화면(v1.대구_공실추천_데모.html)에 실제 데이터를 넣어 만든다.

화면은 점수 엔진(scoring_engine.py)이 계산한 인자 점수를 그대로 읽고,
사용자 입력에 따라 바뀌는 것(임대료 부담, 희망 면적일 때의 면적 적합도, 그룹 가중치)만 화면에서 다시 계산한다.
→ 같은 조건이면 화면 점수 = 엔진 점수.

입력
  data/07.대구_매물유형별_csv/대구_구역별_매물 (최종).csv
  data/09.스코어링/점수_v1.csv, 점수_v1_config.json, 외부인자_v1.csv, 외부인자_v1_meta.json, 건물용도_v1.csv
  data/08.외부데이터/01_상가정보/ 대구 상가정보 CSV  (주변 동종 상가 지도·목록용)
템플릿  data/scripts/demo_template.html
출력    발표용 데모파일/v1.대구_공실추천_데모.html   (내 컴퓨터에서 열기: 평가는 이 브라우저에 저장, JSON 내보내기)
        data/scripts/out/demo_artifact.html        (claude.ai 게시용: 평가는 artifact 공유 DB에 저장)

실행: py -I data/scripts/build_demo.py
"""
import csv
import json
import os
import re
import sys
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import external_factors as ef  # noqa: E402  (상가 업종 분류 규칙을 그대로 재사용)

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
DATA = os.path.join(ROOT, "data")
SC = os.path.join(DATA, "09.스코어링")
LISTING_CSV = os.path.join(DATA, "07.대구_매물유형별_csv", "대구_구역별_매물 (최종).csv")
TEMPLATE = os.path.join(HERE, "demo_template.html")
OUT = os.path.join(ROOT, "발표용 데모파일", "v1.대구_공실추천_데모.html")
OUT_PUBLISH = os.path.join(HERE, "out", "demo_artifact.html")   # claude.ai 게시용 (평가가 팀 DB에 쌓임)
LEAFLET_CSS = os.path.join(HERE, "vendor", "leaflet-1.9.4.css")
DATA_DATE = date(2026, 11, 10)

DEMAND_LABEL = {"pop_total": "전체 거주인구", "pop_6_18": "6~18세 거주", "pop_20_39": "20~39세 거주", "pop_20_49": "20~49세 거주",
                "pop_20_59": "20~59세 거주", "pop_65p": "65세 이상 거주", "workers": "종사자(직장인구)"}


def rd(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return {r["매물번호"]: r for r in csv.DictReader(f)}


def num(v, nd=1):
    try:
        x = float(v)
    except (TypeError, ValueError):
        return None
    return round(x, nd)


def intval(v):
    try:
        return int(float(v))
    except (TypeError, ValueError):
        return None


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    with open(LISTING_CSV, encoding="utf-8-sig", newline="") as f:
        listings = list(csv.DictReader(f))
    score, ext, bld = rd(os.path.join(SC, "점수_v1.csv")), rd(os.path.join(SC, "외부인자_v1.csv")), rd(os.path.join(SC, "건물용도_v1.csv"))
    with open(os.path.join(SC, "점수_v1_config.json"), encoding="utf-8") as f:
        cfg = json.load(f)
    with open(os.path.join(SC, "외부인자_v1_meta.json"), encoding="utf-8") as f:
        emeta = json.load(f)
    cats = list(cfg["preset"].keys())
    radius = emeta["업종별_반경_m"]
    demand = {c: " + ".join(DEMAND_LABEL.get(k, k) for k in emeta.get("배후수요_지표", {}).get(c, [])) for c in cats}

    reasons, ridx = [], {}

    def reason_id(s):
        if not s:
            return -1
        if s not in ridx:
            ridx[s] = len(reasons)
            reasons.append(s)
        return ridx[s]

    rows = []
    for L in listings:
        k = L["매물번호"]
        s, e, b = score.get(k, {}), ext.get(k, {}), bld.get(k, {})
        try:
            days = (DATA_DATE - date.fromisoformat(L["확인일"])).days
        except ValueError:
            days = None
        per = []
        for c in cats:
            per.append([num(s.get("층_" + c)), num(s.get("교통_" + c)), num(s.get("상권활성도_" + c)), num(s.get("배후수요_" + c)),
                        num(s.get("용도일치도_" + c)), num(s.get("건물용도_" + c)), num(s.get("면적적합도_" + c)),
                        b.get("등급_" + c, "") or "", reason_id(b.get("사유_" + c, "")), intval(e.get("동종_" + c))])
        text = (L["특징"] or "")
        rows.append([
            k, L["구"], L["법정동"], (L["건물명"] or b.get("대장_건물명", "") or "").strip(), L["층"], intval(L["전체층"]),
            num(L["전용면적"], 2), intval(L["보증금"]), intval(L["월세"]), intval(L["관리비"]) if (L["관리비"] or "").strip() else None,
            (L["추천용도"] or "")[:60], text[:90], intval(L["역거리_m"]), intval(L["정류소거리_m"]), L["사용승인일"],
            num(s.get("가성비_비율"), 2), s.get("가성비_기준", ""), 1 if s.get("무권리") == "True" else 0, days,
            num(L["경도"], 6), num(L["위도"], 6), L["링크"], 1 if re.search(r"사진|실사진", text) else 0,
            num(s.get("가성비")), num(s.get("보증금점수")), num(s.get("건물연식")),
            b.get("매칭신뢰도", ""), b.get("매칭방법", ""), (b.get("해당층_용도") or b.get("대장_주용도") or ""), b.get("용도대분류", ""),
            intval(e.get("상가수_300m")), intval(e.get("상가수_500m")), (e.get("행정동") or "").replace("대구광역시 ", ""),
            per])

    # 주변 동종 상가: 우리 8개 업종으로 분류되는 상가만, 좌표는 (경도-128, 위도-35) × 1,000,000 정수
    classify = ef.make_classifier()
    stores = {c: [] for c in cats}
    with ef.open_text(ef.find_store_csv()) as f:
        for r in csv.DictReader(f):
            cl = classify(r)
            if not cl:
                continue
            try:
                lon, lat = float(r["경도"]), float(r["위도"])
            except (TypeError, ValueError):
                continue
            nm = (r.get("상호명") or "").strip()
            if r.get("지점명"):
                nm += " " + r["지점명"].strip()
            stores[cl[0]].append([round((lon - 128) * 1e6), round((lat - 35) * 1e6), nm[:24]])

    # 법정동 경계 (fetch_emd_boundary.py 결과): 매물이 있는 구·법정동만, 좌표 소수 5자리(약 1m)
    bounds = {}
    bfile = os.path.join(DATA, "08.외부데이터", "07_법정동경계", "대구_법정동경계_vworld.geojson")
    if os.path.exists(bfile):
        used = {(r[1], r[2]) for r in rows}
        with open(bfile, encoding="utf-8") as f:
            for ft in json.load(f)["features"]:
                parts = ft["properties"]["full_nm"].split()
                if len(parts) == 3 and (parts[1], parts[2]) in used:
                    bounds[parts[1] + "|" + parts[2]] = [[[[round(x, 5), round(y, 5)] for x, y in ring] for ring in poly]
                                                         for poly in ft["geometry"]["coordinates"]]
    missing = sorted({r[1] + "|" + r[2] for r in rows} - set(bounds))

    payload = {"date": DATA_DATE.isoformat(), "cats": cats, "radius": radius, "demand": demand, "reasons": reasons, "rows": rows,
               "source": "점수 엔진 %s · 외부인자·건물용도 결과 · 매물 %d건" % (cfg.get("version"), len(rows))}
    with open(TEMPLATE, encoding="utf-8") as f:
        html = f.read()
    # Leaflet 스타일은 파일 안에 넣는다 (claude.ai 게시 화면은 외부 CSS를 막음)
    with open(LEAFLET_CSS, encoding="utf-8") as f:
        html = html.replace("/*@@LEAFLET_CSS@@*/", f.read())
    for tag, obj in (("CFG", cfg), ("DATA", payload), ("STORES", {"cats": cats, "list": [stores[c] for c in cats]}), ("BOUNDS", bounds)):
        mark = "/*@@%s@@*/null" % tag
        if mark not in html:
            raise SystemExit("템플릿에 %s 자리가 없습니다" % mark)
        html = html.replace(mark, json.dumps(obj, ensure_ascii=False, separators=(",", ":")))
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(html)
    # 게시용: claude.ai가 문서 머리(doctype·charset·viewport)를 직접 붙이므로 빼고 저장
    head = '<!doctype html>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n'
    if not html.startswith(head):
        raise SystemExit("템플릿 첫 세 줄이 예상과 다릅니다 (게시용 파일을 만들 수 없음)")
    os.makedirs(os.path.dirname(OUT_PUBLISH), exist_ok=True)
    with open(OUT_PUBLISH, "w", encoding="utf-8") as f:
        f.write(html[len(head):])
    print("작성:", OUT, "%.1f MB" % (os.path.getsize(OUT) / 1e6), "| 매물", len(rows), "| 상가",
          {c: len(v) for c, v in stores.items()}, "| 사유 문구", len(reasons), "| 법정동 경계", len(bounds), "미매칭", missing)


if __name__ == "__main__":
    sys.exit(main())
