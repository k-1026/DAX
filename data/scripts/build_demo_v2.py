"""v2 데모 화면(v2.대구_공실추천(데모).html)에 실제 매물·점수·법정동 경계를 넣어 만든다.

2026-11-30부터 화면 점수는 산식 기준본 v3(점수_v3.csv · 점수_v3_config.json · 건물용도_v2.csv · 입지인자_v2.csv)를 쓴다.
임대료 부담+보증금만 화면에서 예산 후보로 다시 계산(엔진 make_cost_scorer와 같은 식). 행 변환 규칙은 v1 빌드(build_demo.py)와 같고, v2에서 추가로 하는 일:
  1. 매물 좌표 ↔ 저장된 법정동 교차검증 (구 + 법정동 기준, 같은 이름의 동이 다른 구에 있음)
     - 일치: 좌표가 그 법정동 경계 안
     - 불일치: 좌표가 다른 법정동 경계 안(또는 대구 밖) → 고치지 않고 플래그, 저장된 법정동으로 집계
     - 좌표 없음: 지도에서 빼고 "위치 미확인"으로 따로 집계
  2. 법정동 경계 중심점(면적 가중 무게중심, 경계 밖이면 경계 안 대표점) → 지도 배지 위치
  3. 법정동 경계·구 경계선 (간략화, 위경도) → HTML 안에 넣음
     지도 배경은 v1과 같은 브이월드 배경지도(지하철·하천·도로명·건물명). 내 컴퓨터에서 열 때만 쓰고,
     Leaflet 스타일·스크립트는 파일 안에 넣어 더블클릭으로 바로 열린다.
     못 불러오면(게시 화면·오프라인) 화면이 법정동 경계를 색칠해 배경으로 그린다.

입력   build_demo.py와 같음 + data/08.외부데이터/07_법정동경계/대구_법정동경계_vworld.geojson
템플릿 data/scripts/demo_template_v2.html
출력   발표용 데모파일/v2.대구_공실추천(데모).html   (--out 경로로 바꿀 수 있음: 검증용 빌드)
       data/09.스코어링/법정동_좌표검증_v1.csv   (매물별 검증 결과)

실행: py -I data/scripts/build_demo_v2.py [--out 경로]
"""
import csv
import json
import math
import os
import re
import sys
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_demo as bd  # noqa: E402  (입력 경로·행 변환 규칙을 v1과 같게 유지)

TEMPLATE = os.path.join(HERE, "demo_template_v2.html")
OUT = os.path.join(bd.ROOT, "발표용 데모파일", "v2.대구_공실추천(데모).html")
CHECK_CSV = os.path.join(bd.SC, "법정동_좌표검증_v1.csv")
BOUND_FILE = os.path.join(bd.DATA, "08.외부데이터", "07_법정동경계", "대구_법정동경계_vworld.geojson")
MAP_GUS = ["중구", "동구", "서구", "남구", "북구", "수성구", "달서구", "달성군"]   # 매물 CSV 범위 (군위군 제외)

# 거리 근사: external_factors.py와 같은 값 (대구 위도 35.87°)
LAT0 = 35.87
MX = 111320 * math.cos(math.radians(LAT0))
MY = 110574.0
SIMPLIFY_M = 4       # 경계 간략화 허용 오차(m): 배경지도 위에 겹쳐도 어긋나 보이지 않는 수준
LEAFLET_CSS = os.path.join(HERE, "vendor", "leaflet-1.9.4.css")
LEAFLET_JS = os.path.join(HERE, "vendor", "leaflet-1.9.4.js")   # bplepay/node_modules/leaflet 1.9.4 dist 사본 (CSS와 같은 배포본)


# ------------------------------------------------------------------ 도형 계산 (순수 파이썬)
def to_m(lon, lat, lon0):
    return ((lon - lon0) * MX, (LAT0 - lat) * MY)   # y는 아래로 증가 (화면 좌표와 같은 방향)


def to_ll(x, y, lon0):
    return [round(LAT0 - y / MY, 5), round(lon0 + x / MX, 5)]   # [위도, 경도] (Leaflet 순서), 소수 5자리 ≈ 1m


def in_ring(x, y, ring):
    inside = False
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def in_multi(x, y, mp):
    for poly in mp:
        if in_ring(x, y, poly[0]) and not any(in_ring(x, y, h) for h in poly[1:]):
            return True
    return False


def seg_dist(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    L2 = dx * dx + dy * dy
    t = 0 if L2 == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
    qx, qy = ax + t * dx - px, ay + t * dy - py
    return math.hypot(qx, qy)


def dist_to_multi(x, y, mp):
    best = float("inf")
    for poly in mp:
        for ring in poly:
            for i in range(len(ring) - 1):
                best = min(best, seg_dist(x, y, ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]))
    return best


def ring_area_centroid(ring):
    a = cx = cy = 0.0
    for i in range(len(ring) - 1):
        x0, y0 = ring[i]
        x1, y1 = ring[i + 1]
        c = x0 * y1 - x1 * y0
        a += c
        cx += (x0 + x1) * c
        cy += (y0 + y1) * c
    if a == 0:
        return 0.0, ring[0][0], ring[0][1]
    return abs(a / 2), cx / (3 * a), cy / (3 * a)


def multi_centroid(mp):
    """면적 가중 무게중심 (구멍은 빼고). 반환 (면적, x, y)."""
    A = X = Y = 0.0
    for poly in mp:
        for k, ring in enumerate(poly):
            a, cx, cy = ring_area_centroid(ring)
            sgn = 1 if k == 0 else -1
            A += sgn * a
            X += sgn * a * cx
            Y += sgn * a * cy
    return A, X / A, Y / A


def interior_point(mp, y_hint):
    """중심점이 경계 밖(오목한 모양)일 때: 가장 큰 폴리곤에서 y_hint 가로선이 지나는 가장 긴 구간의 가운데."""
    poly = max(mp, key=lambda p: ring_area_centroid(p[0])[0])
    ys = [p[1] for p in poly[0]]
    for y in [y_hint] + [min(ys) + (max(ys) - min(ys)) * f for f in (0.5, 0.4, 0.6, 0.3, 0.7)]:
        xs = []
        for ring in poly:
            for i in range(len(ring) - 1):
                (x0, y0), (x1, y1) = ring[i], ring[i + 1]
                if (y0 > y) != (y1 > y):
                    xs.append(x0 + (y - y0) * (x1 - x0) / (y1 - y0))
        xs.sort()
        segs = [(xs[i], xs[i + 1]) for i in range(0, len(xs) - 1, 2)]
        if segs:
            a, b = max(segs, key=lambda s: s[1] - s[0])
            return (a + b) / 2, y
    return poly[0][0]


def simplify(pts, tol):
    """Douglas–Peucker (닫힌 고리)."""
    if len(pts) < 5:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    # 닫힌 고리는 시작점에서 가장 먼 점을 하나 더 고정해 두 갈래로 나눈다
    far = max(range(len(pts)), key=lambda i: math.hypot(pts[i][0] - pts[0][0], pts[i][1] - pts[0][1]))
    keep[far] = True
    stack = [(0, far), (far, len(pts) - 1)]
    while stack:
        s, e = stack.pop()
        if e - s < 2:
            continue
        ax, ay = pts[s]
        bx, by = pts[e]
        idx, dmax = -1, -1.0
        for i in range(s + 1, e):
            d = seg_dist(pts[i][0], pts[i][1], ax, ay, bx, by)
            if d > dmax:
                idx, dmax = i, d
        if dmax > tol:
            keep[idx] = True
            stack += [(s, idx), (idx, e)]
    out = [p for p, k in zip(pts, keep) if k]
    return out if len(out) >= 4 else pts


def poly_ll(mp, lon0):
    out = []
    for poly in mp:
        rings = []
        for ring in poly:
            q = []
            for x, y in simplify(ring, SIMPLIFY_M):
                p = to_ll(x, y, lon0)
                if not q or q[-1] != p:
                    q.append(p)
            if len(q) >= 4:
                rings.append(q[:-1])
        if rings:
            out.append(rings)
    return out


def gu_lines(feats, lon0):
    """구 경계선: 서로 다른 구의 법정동이 함께 쓰는 변만 이어 붙여 그린다 (원본 꼭짓점이 공유되는 변 기준)."""
    owner = {}
    for ft in feats:
        _, gu, _ = ft["properties"]["full_nm"].split()
        if gu not in MAP_GUS:
            continue
        for poly in ft["geometry"]["coordinates"]:
            for ring in poly:
                for a, b in zip(ring, ring[1:]):
                    k = (tuple(a), tuple(b)) if tuple(a) < tuple(b) else (tuple(b), tuple(a))
                    owner.setdefault(k, set()).add(gu)
    edges = [k for k, g in owner.items() if len(g) > 1]
    # 구 인접 관계 → 이웃한 구끼리 다른 색이 되도록 4색 탐욕 배정 (지도 바탕색 구분용)
    nbr = {g: set() for g in MAP_GUS}
    for k in edges:
        gs = list(owner[k])
        for a in gs:
            nbr[a].update(x for x in gs if x != a)
    tone = {}
    for g in sorted(MAP_GUS, key=lambda g: -len(nbr[g])):
        used_t = {tone[n] for n in nbr[g] if n in tone}
        tone[g] = next(t for t in range(8) if t not in used_t)
    gu_lines.tone = tone
    adj = {}
    for a, b in edges:
        adj.setdefault(a, []).append(b)
        adj.setdefault(b, []).append(a)
    used, lines = set(), []

    def walk(start, nxt):
        line = [start, nxt]
        used.add((start, nxt) if start < nxt else (nxt, start))
        prev, cur = start, nxt
        while len(adj[cur]) == 2:
            n2 = adj[cur][0] if adj[cur][1] == prev else adj[cur][1]
            e = (cur, n2) if cur < n2 else (n2, cur)
            if e in used:
                break
            used.add(e)
            line.append(n2)
            prev, cur = cur, n2
        return line

    for node in [n for n in adj if len(adj[n]) != 2] + list(adj):
        for nb in adj[node]:
            e = (node, nb) if node < nb else (nb, node)
            if e not in used:
                lines.append(walk(node, nb))
    out = []
    for line in lines:
        pts = [to_m(x, y, lon0) for x, y in line]
        if len(pts) > 2:
            pts = simplify(pts, SIMPLIFY_M) if pts[0] == pts[-1] else open_simplify(pts, SIMPLIFY_M)
        q = []
        for x, y in pts:
            p = to_ll(x, y, lon0)
            if not q or q[-1] != p:
                q.append(p)
        if len(q) >= 2:
            out.append(q)
    return out


def open_simplify(pts, tol):
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        s, e = stack.pop()
        if e - s < 2:
            continue
        idx, dmax = -1, -1.0
        for i in range(s + 1, e):
            d = seg_dist(pts[i][0], pts[i][1], pts[s][0], pts[s][1], pts[e][0], pts[e][1])
            if d > dmax:
                idx, dmax = i, d
        if dmax > tol:
            keep[idx] = True
            stack += [(s, idx), (idx, e)]
    return [p for p, k in zip(pts, keep) if k]


# ------------------------------------------------------------------ 매물 행 (build_demo.py와 같은 순서·같은 값)
def listing_rows():
    with open(bd.LISTING_CSV, encoding="utf-8-sig", newline="") as f:
        listings = list(csv.DictReader(f))
    # 2026-11-30: 화면 점수 = 산식 기준본 v3 (scoring_engine.py --formula v3). 주변 동종 상가 수만 외부인자_v1(업종 반경)에서 읽음
    score = bd.rd(os.path.join(bd.SC, "점수_v3.csv"))
    ext = bd.rd(os.path.join(bd.SC, "외부인자_v1.csv"))
    bld = bd.rd(os.path.join(bd.SC, "건물용도_v2.csv"))
    loc = bd.rd(os.path.join(bd.SC, "입지인자_v2.csv"))
    with open(os.path.join(bd.SC, "점수_v3_config.json"), encoding="utf-8") as f:
        cfg = json.load(f)
    for k in ("basis", "sub", "floor_rule", "area_rule", "value_v3", "loc_legacy", "building_impute"):   # 화면에 안 쓰는 큰 항목
        cfg.pop(k, None)
    for c in cfg["preset"]:
        cfg["preset"][c].pop("area_curve", None)
    with open(os.path.join(bd.SC, "외부인자_v1_meta.json"), encoding="utf-8") as f:
        emeta = json.load(f)
    cats = list(cfg["preset"].keys())
    demand = {c: " + ".join(bd.DEMAND_LABEL.get(k, k) for k in emeta.get("배후수요_지표", {}).get(c, [])) for c in cats}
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
        s, e, b, lc = score.get(k, {}), ext.get(k, {}), bld.get(k, {}), loc.get(k, {})
        try:
            days = (bd.DATA_DATE - date.fromisoformat(L["확인일"])).days
        except ValueError:
            days = None
        per = []
        for c in cats:
            per.append([bd.num(s.get("층_" + c)), bd.num(s.get("교통_" + c)), bd.num(s.get("상권활성도_" + c)), bd.num(s.get("배후수요_" + c)),
                        bd.num(s.get("용도일치도_" + c)), bd.num(s.get("건물용도_" + c)), bd.num(s.get("면적적합도_" + c)),
                        b.get("등급_" + c, "") or "", reason_id(b.get("사유_" + c, "")), bd.intval(e.get("동종_" + c))])
        text = (L["특징"] or "")
        rows.append([
            k, L["구"], L["법정동"], (L["건물명"] or b.get("대장_건물명", "") or "").strip(), L["층"], bd.intval(L["전체층"]),
            bd.num(L["전용면적"], 2), bd.intval(L["보증금"]), bd.intval(L["월세"]), bd.intval(L["관리비"]) if (L["관리비"] or "").strip() else None,
            (L["추천용도"] or "")[:60], text[:90], bd.intval(lc.get("역거리_대경선포함_m")) if lc.get("역거리_대경선포함_m") else bd.intval(L["역거리_m"]),
            bd.intval(L["정류소거리_m"]), L["사용승인일"],
            bd.num(s.get("가성비_비율"), 2), s.get("가성비_기준", ""), 1 if s.get("무권리") == "True" else 0, days,
            bd.num(L["경도"], 6), bd.num(L["위도"], 6), L["링크"], 1 if re.search(r"사진|실사진", text) else 0,
            bd.num(s.get("가성비")), 1 if s.get("건물용도_추정") == "True" else 0, bd.num(s.get("건물연식")),
            b.get("매칭신뢰도", ""), b.get("매칭방법", ""), (b.get("해당층_용도") or b.get("대장_주용도") or ""), b.get("용도대분류", ""),
            bd.intval(lc.get("상가수_200m")), [bd.intval(lc.get(n)) for n in ("인구20_49_300m", "종사자_300m", "인구6_18_300m")],
            (e.get("행정동") or "").replace("대구광역시 ", ""),
            per])
    return cfg, cats, emeta["업종별_반경_m"], demand, reasons, rows


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    out_path = OUT
    if "--out" in sys.argv:
        out_path = os.path.abspath(sys.argv[sys.argv.index("--out") + 1])
    cfg, cats, radius, demand, reasons, rows = listing_rows()

    # ---- 법정동 경계 (8개 구·군), 미터 좌표로 변환
    with open(BOUND_FILE, encoding="utf-8") as f:
        feats = json.load(f)["features"]
    lon0 = 128.0
    shapes = {}   # "구|법정동" → MultiPolygon (미터)
    for ft in feats:
        _, gu, dong = ft["properties"]["full_nm"].split()
        if gu not in MAP_GUS:
            continue
        shapes[gu + "|" + dong] = [[[to_m(x, y, lon0) for x, y in ring] for ring in poly] for poly in ft["geometry"]["coordinates"]]
    bbox = {k: (min(p[0] for poly in mp for p in poly[0]), min(p[1] for poly in mp for p in poly[0]),
                max(p[0] for poly in mp for p in poly[0]), max(p[1] for poly in mp for p in poly[0])) for k, mp in shapes.items()}

    # ---- 1. 좌표 교차검증
    FLAG = {0: "일치", 1: "불일치", 2: "좌표없음", 3: "경계없음"}
    check = []
    for r in rows:
        key, lon, lat = r[1] + "|" + r[2], r[19], r[20]
        actual, dist = "", None
        if lon is None or lat is None:
            flag = 2
        elif key not in shapes:
            flag = 3
        else:
            x, y = to_m(lon, lat, lon0)
            if in_multi(x, y, shapes[key]):
                flag = 0
            else:
                flag = 1
                dist = round(dist_to_multi(x, y, shapes[key]))
                for k2, mp in shapes.items():
                    b = bbox[k2]
                    if b[0] <= x <= b[2] and b[1] <= y <= b[3] and in_multi(x, y, mp):
                        actual = k2
                        break
                actual = actual or "대구 8개 구·군 밖"
        r += [flag, actual, dist]

    # ---- 2·3. 지도: 법정동 경계(위경도)·중심점·범위
    dongs, fallback = {}, []
    for key, mp in shapes.items():
        _, cx, cy = multi_centroid(mp)
        if not in_multi(cx, cy, mp):
            cx, cy = interior_point(mp, cy)
            fallback.append(key)
        b = bbox[key]   # 미터 좌표 (x 서→동, y 북→남)
        sw, ne = to_ll(b[0], b[3], lon0), to_ll(b[2], b[1], lon0)
        dongs[key] = {"p": poly_ll(mp, lon0), "c": to_ll(cx, cy, lon0), "b": [sw, ne], "m": [cx, cy]}
    gus = {}
    for gu in MAP_GUS:   # 구 이름 위치: 구 안 법정동 중심점의 면적 가중 평균에 가장 가까운 법정동 중심점 (구 경계 안에 오도록)
        ks = [k for k in shapes if k.startswith(gu + "|")]
        cs = [(multi_centroid(shapes[k])[0], dongs[k]["m"], dongs[k]["c"]) for k in ks]
        A = sum(a for a, _, _ in cs)
        mx_, my_ = sum(a * m[0] for a, m, _ in cs) / A, sum(a * m[1] for a, m, _ in cs) / A
        gus[gu] = min(cs, key=lambda t: (t[1][0] - mx_) ** 2 + (t[1][1] - my_) ** 2)[2]
    for d in dongs.values():
        d.pop("m")

    # ---- 검증 결과 파일
    with open(CHECK_CSV, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["매물번호", "구", "법정동", "판정", "좌표상_법정동", "저장된_법정동_경계까지_m"])
        for r in rows:
            w.writerow([r[0], r[1], r[2], FLAG[r[34]], r[35].replace("|", " "), "" if r[36] is None else r[36]])

    n = len(rows)
    cnt = {v: sum(1 for r in rows if r[34] == k) for k, v in FLAG.items()}
    mism = [r for r in rows if r[34] == 1]
    near = sum(1 for r in mism if r[36] is not None and r[36] <= 20)
    with_coord = n - cnt["좌표없음"] - cnt["경계없음"]
    summary = {"total": n, "ok": cnt["일치"], "mismatch": cnt["불일치"], "nocoord": cnt["좌표없음"], "nobound": cnt["경계없음"],
               "mismatchRate": round(100 * cnt["불일치"] / with_coord, 2) if with_coord else None, "mismatchNear20": near}

    payload = {"date": bd.DATA_DATE.isoformat(), "cats": cats, "radius": radius, "demand": demand, "reasons": reasons, "rows": rows,
               "check": summary, "source": "점수 엔진 %s · 외부인자·건물용도 결과 · 매물 %d건" % (cfg.get("version"), n)}
    guline = gu_lines(feats, lon0)
    mapdata = {"gus": gus, "dongs": dongs, "guLine": guline, "tone": gu_lines.tone,
               "source": "법정동 경계: 브이월드 LT_C_ADEMD_INFO (국토교통부), 허용 오차 %dm로 간략화" % SIMPLIFY_M}

    with open(TEMPLATE, encoding="utf-8") as f:
        html = f.read()
    with open(LEAFLET_CSS, encoding="utf-8") as f:   # Leaflet 스타일은 파일 안에 넣는다 (v1과 같음)
        css = f.read()
    if "/*@@LEAFLET_CSS@@*/" not in html:
        raise SystemExit("템플릿에 LEAFLET_CSS 자리가 없습니다")
    html = html.replace("/*@@LEAFLET_CSS@@*/", css)
    with open(LEAFLET_JS, encoding="utf-8") as f:     # Leaflet 스크립트도 파일 안에 넣는다 → 더블클릭으로 바로 실행 (인터넷은 배경지도 타일에만 필요)
        ljs = f.read()
    if "/*@@LEAFLET_JS@@*/" not in html or "</script" in ljs:
        raise SystemExit("템플릿에 LEAFLET_JS 자리가 없거나 Leaflet 스크립트를 넣을 수 없습니다")
    html = html.replace("/*@@LEAFLET_JS@@*/", ljs)
    for tag, obj in (("CFG", cfg), ("DATA", payload), ("MAP", mapdata)):
        mark = "/*@@%s@@*/null" % tag
        if mark not in html:
            raise SystemExit("템플릿에 %s 자리가 없습니다" % mark)
        html = html.replace(mark, json.dumps(obj, ensure_ascii=False, separators=(",", ":")))
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        f.write(html)

    print("작성:", out_path, "%.2f MB" % (os.path.getsize(out_path) / 1e6))
    print("매물 %d건 | 일치 %d · 불일치 %d (좌표 있는 매물의 %s%%, 그중 경계 20m 이내 %d건) · 좌표 없음 %d · 경계 없음 %d" % (
        n, cnt["일치"], cnt["불일치"], summary["mismatchRate"], near, cnt["좌표없음"], cnt["경계없음"]))
    print("구 바탕색 배정:", gu_lines.tone)
    print("법정동 경계 %d곳 (중심점이 경계 밖이라 대표점 사용: %s)" % (len(dongs), ", ".join(fallback) or "없음"))
    print("검증 파일:", CHECK_CSV)
    for r in sorted(mism, key=lambda r: -(r[36] or 0))[:15]:
        print("  불일치", r[0], r[1], r[2], "→ 좌표상", r[35].replace("|", " "), "· 경계까지 %sm" % r[36])


if __name__ == "__main__":
    sys.exit(main())
