"""산식 기준본 v3 점검: 결측 · 분포 · 상관, v2와 비교. 결과는 09.스코어링/점수_v3_점검.json"""
import csv, json, os, sys, math, random
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, r"C:\Users\Green\Desktop\k뉴딜\data\scripts")
import scoring_engine as se

OUT = se.OUT
CATS = se.CATS
rd = lambda v: csv.DictReader(open(os.path.join(OUT, "점수_%s.csv" % v), encoding="utf-8-sig"))
A = {r["매물번호"]: r for r in rd("v2")}
B = {r["매물번호"]: r for r in rd("v3")}
num = se.num


def q(xs, p):
    xs = sorted(xs)
    return round(se.quantile(xs, p), 1) if xs else None


def desc(xs):
    xs = [x for x in xs if x is not None]
    if not xs:
        return None
    m = sum(xs) / len(xs)
    sd = math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1))
    return {"n": len(xs), "평균": round(m, 1), "표준편차": round(sd, 1), "p10": q(xs, 10), "p50": q(xs, 50), "p90": q(xs, 90),
            "최소": round(min(xs), 1), "최대": round(max(xs), 1)}


def rank(xs):
    o = sorted(range(len(xs)), key=lambda i: xs[i])
    r = [0.0] * len(xs)
    i = 0
    while i < len(o):
        j = i
        while j + 1 < len(o) and xs[o[j + 1]] == xs[o[i]]:
            j += 1
        for k in range(i, j + 1):
            r[o[k]] = (i + j) / 2
        i = j + 1
    return r


def pearson(a, b):
    n = len(a)
    ma, mb = sum(a) / n, sum(b) / n
    sa = math.sqrt(sum((x - ma) ** 2 for x in a))
    sb = math.sqrt(sum((x - mb) ** 2 for x in b))
    return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (sa * sb) if sa and sb else None


def spearman(a, b):
    p = pearson(rank(a), rank(b))
    return None if p is None else round(p, 3)


rep = {"매물수": len(B)}
# 1) 결측: 인자별로 값이 비는 매물 수 (업종 무관 인자 / 업종별 인자)
common = ["임대료보증금", "가성비", "건물연식"]
per_cat = ["층", "면적적합도", "교통", "상권활성도", "배후수요", "용도일치도", "건물용도"]
miss = {}
for n in common:
    miss[n] = {"v2": sum(1 for r in A.values() if not r[n]), "v3": sum(1 for r in B.values() if not r[n])}
for n in per_cat:
    miss[n] = {"v2": sum(1 for r in A.values() if not r[n + "_식음료"]), "v3": sum(1 for r in B.values() if not r[n + "_식음료"])}
rep["결측_매물수(식음료 기준)"] = miss
rep["반영률_중앙값"] = {c: {"v2": q([num(r["반영률_" + c]) for r in A.values()], 50), "v3": q([num(r["반영률_" + c]) for r in B.values()], 50)} for c in CATS}
rep["추천대상수"] = {c: {"v2": sum(r["추천대상_" + c] == "True" for r in A.values()), "v3": sum(r["추천대상_" + c] == "True" for r in B.values())} for c in CATS}

# 2) 분포: 바뀐 인자
dist = {}
for n in ("가성비", "임대료보증금"):
    dist[n] = {"v2": desc([num(r[n]) for r in A.values()]), "v3": desc([num(r[n]) for r in B.values()])}
for n in ("용도일치도", "건물용도"):
    dist[n] = {c: {"v2": desc([num(r["%s_%s" % (n, c)]) for r in A.values()]), "v3": desc([num(r["%s_%s" % (n, c)]) for r in B.values()])} for c in CATS}
for g in ("비용", "업종적합"):
    dist[g + "_그룹"] = {c: {"v2": desc([num(r["%s_%s" % (g, c)]) for r in A.values()]), "v3": desc([num(r["%s_%s" % (g, c)]) for r in B.values()])} for c in CATS}
dist["총점"] = {c: {"v2": desc([num(r["총점_" + c]) for r in A.values() if r["추천대상_" + c] == "True"]),
                    "v3": desc([num(r["총점_" + c]) for r in B.values() if r["추천대상_" + c] == "True"])} for c in CATS}
rep["분포"] = dist

# 건물 용도 등급 분포 (점수 → 등급)
G = {100.0: "A", 80.0: "B", 40.0: "C", 30.0: "D"}
rep["건물용도_등급"] = {c: {v: dict(sorted({g: sum(1 for r in X.values() if G.get(num(r["건물용도_" + c])) == g) for g in "ABCD"}.items()),
                             빈칸=sum(1 for r in X.values() if not r["건물용도_" + c])) for v, X in (("v2", A), ("v3", B))} for c in CATS}

# 가성비 단계별
rep["가성비_단계"] = {}
for r in B.values():
    k = (r.get("가성비_기준") or "").replace("(중복)", "")
    rep["가성비_단계"][k] = rep["가성비_단계"].get(k, 0) + 1

# 3) 상관: 같은 그룹 안 두 인자 (스피어만), v3
cor = {}
both = lambda xs, ys: [(x, y) for x, y in zip(xs, ys) if x is not None and y is not None]
ids = list(B)
for v, X in (("v2", A), ("v3", B)):
    p = both([num(X[i]["임대료보증금"]) for i in ids], [num(X[i]["가성비"]) for i in ids])
    cor.setdefault("임대료보증금~가성비", {})[v] = spearman(*zip(*p))
    for c in CATS:
        p = both([num(X[i]["용도일치도_" + c]) for i in ids], [num(X[i]["건물용도_" + c]) for i in ids])
        cor.setdefault("용도일치도~건물용도", {}).setdefault(c, {})[v] = spearman(*zip(*p))
# 인자 v2 ↔ v3 (같은 인자 식 바뀐 정도)
p = both([num(A[i]["가성비"]) for i in ids], [num(B[i]["가성비"]) for i in ids])
cor["가성비_v2~v3"] = spearman(*zip(*p))
# 그룹끼리 (v3, 식음료): 4그룹 상관행렬
for c in ("식음료", "교육", "의료"):
    m = {}
    for i, g1 in enumerate(se.GROUPS):
        for g2 in se.GROUPS[i + 1:]:
            p = both([num(B[k]["%s_%s" % (g1, c)]) for k in ids], [num(B[k]["%s_%s" % (g2, c)]) for k in ids])
            m[g1 + "~" + g2] = spearman(*zip(*p))
    cor["그룹끼리_v3_" + c] = m
rep["상관_스피어만"] = cor

# 4) v2 → v3 순위 변화 (추천 대상끼리)
chg = {}
for c in CATS:
    ok = [i for i in ids if A[i]["추천대상_" + c] == "True" and B[i]["추천대상_" + c] == "True"]
    a = [num(A[i]["총점_" + c]) for i in ok]
    b = [num(B[i]["총점_" + c]) for i in ok]
    ta = [i for i, _ in sorted(((i, num(A[i]["총점_" + c])) for i in ids if A[i]["추천대상_" + c] == "True"), key=lambda t: -t[1])]
    tb = [i for i, _ in sorted(((i, num(B[i]["총점_" + c])) for i in ids if B[i]["추천대상_" + c] == "True"), key=lambda t: -t[1])]
    chg[c] = {"순위상관": spearman(a, b), "상위10_유지": len(set(ta[:10]) & set(tb[:10])), "상위50_유지": len(set(ta[:50]) & set(tb[:50])),
              "총점_평균변화": round(sum(y - x for x, y in zip(a, b)) / len(a), 1)}
rep["v2_v3_순위변화"] = chg

json.dump(rep, open(os.path.join(OUT, "점수_v3_점검.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(json.dumps(rep, ensure_ascii=False, indent=1))
