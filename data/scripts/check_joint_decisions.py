"""합동 결정 진행안(11-30 권혜림 제안) 적용 점검.
① 적용 전 v3(점수_v3 이전본) → 적용 후 v3 순위 변화, D7 채움 건수
② D3 민감도: 업종별 그룹 가중치를 그룹마다 ±5점 옮겼을 때 상위 10 · 50 유지와 순위 상관
실행: py -I data/scripts/check_joint_decisions.py <적용 전 점수_v3.csv>
결과: 09.스코어링/합동결정_적용점검.json"""
import csv, json, os, sys
import numpy as np
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scoring_engine as se

OUT, CATS, GROUPS, F, num = se.OUT, se.CATS, se.GROUPS, se.FACTORS, se.num
se.set_formula("v3")
load = lambda p: {r["매물번호"]: r for r in csv.DictReader(open(p, encoding="utf-8-sig"))}
NEW = load(os.path.join(OUT, "점수_v3.csv"))
OLD = load(sys.argv[1]) if len(sys.argv) > 1 else None


def rank(xs):
    xs = np.asarray(xs, float)
    o = np.argsort(xs, kind="mergesort")
    r, s, i = np.empty(len(xs)), xs[o], 0
    while i < len(o):
        j = i
        while j + 1 < len(o) and s[j + 1] == s[i]:
            j += 1
        r[o[i:j + 1]] = (i + j) / 2
        i = j + 1
    return r


spear = lambda a, b: round(float(np.corrcoef(rank(a), rank(b))[0, 1]), 3)
top = lambda D, c, ids: sorted(ids, key=lambda k: -num(D[k]["총점_" + c]))


def compare(A, B, c):
    ok = [k for k in A if A[k]["추천대상_" + c] == "True" and B[k]["추천대상_" + c] == "True"]
    ta = top(A, c, [k for k in A if A[k]["추천대상_" + c] == "True"])
    tb = top(B, c, [k for k in B if B[k]["추천대상_" + c] == "True"])
    return {"순위상관": spear([num(A[k]["총점_" + c]) for k in ok], [num(B[k]["총점_" + c]) for k in ok]),
            "상위10_유지": len(set(ta[:10]) & set(tb[:10])), "상위50_유지": len(set(ta[:50]) & set(tb[:50])),
            "추천대상": [len(ta), len(tb)]}


rep = {"적용내용": {"D2": se.S_V3, "D7": "확인필요 → 같은 주용도 확실한 매물 중앙값(5건 미만이면 업종 전체 80)", "D3": "가설 유지"}}
rep["D7_추정표시_매물수"] = sum(r["건물용도_추정"] == "True" for r in NEW.values())
if OLD:
    rep["적용전_후_v3"] = {c: compare(OLD, NEW, c) for c in CATS}

# D3 민감도: 그룹 점수(적용 후 v3)를 그대로 두고 그룹 가중치만 움직인다
sens = {}
for c in CATS:
    g0 = se.PRESET[c]["g"]
    ids = [k for k in NEW if NEW[k]["추천대상_" + c] == "True"]
    G = {k: [num(NEW[k]["%s_%s" % (g, c)]) for g in GROUPS] for k in ids}
    tot = lambda w: {k: se.wavg(list(zip(w, G[k])))[0] for k in ids}
    base = tot(g0)
    t0 = sorted(ids, key=lambda k: -base[k])
    res = []
    for i, gi in enumerate(GROUPS):
        for d in (5, -5):
            if g0[i] + d <= 0:
                continue
            w = [x + d if j == i else x - d * x / (100 - g0[i]) for j, x in enumerate(g0)]   # 나머지는 비율대로 줄임
            alt = tot(w)
            t1 = sorted(ids, key=lambda k: -alt[k])
            res.append({"그룹": gi, "변화": d, "상위10_유지": len(set(t0[:10]) & set(t1[:10])),
                        "상위50_유지": len(set(t0[:50]) & set(t1[:50])),
                        "순위상관": spear([base[k] for k in ids], [alt[k] for k in ids])})
    sens[c] = {"가설": g0, "결과": res, "상위10_유지_최소": min(r["상위10_유지"] for r in res),
               "가장_민감한_그룹": min(res, key=lambda r: r["상위10_유지"])["그룹"]}
rep["D3_민감도_±5점"] = sens

json.dump(rep, open(os.path.join(OUT, "합동결정_적용점검.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in rep.items() if k != "D3_민감도_±5점"}, ensure_ascii=False))
for c, s in sens.items():
    print(c, s["가설"], "상위10 최소", s["상위10_유지_최소"], s["가장_민감한_그룹"],
          [(r["그룹"], r["변화"], r["상위10_유지"], r["상위50_유지"], r["순위상관"]) for r in s["결과"]])
