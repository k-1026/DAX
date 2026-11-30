"""D2 검토 (2026-11-30): 점수_v3 기준 비용·업종 적합 그룹 안 비중 CRITIC 재계산 (예산 미입력 조건).
결과: 09.스코어링/D2_비용업종적합_CRITIC_v3.json  (엔진·점수 파일은 바꾸지 않음)"""
import csv, json, os, sys, math
import numpy as np
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, r"C:\Users\Green\Desktop\k뉴딜\data\scripts")
import scoring_engine as se

OUT = se.OUT
CATS, GROUPS, F = se.CATS, se.GROUPS, se.FACTORS
num = se.num
rng = np.random.default_rng(1130)
N_BOOT = 200


def load(v):
    return {r["매물번호"]: r for r in csv.DictReader(open(os.path.join(OUT, "점수_%s.csv" % v), encoding="utf-8-sig"))}


def critic(X):
    mn, mx = X.min(0), X.max(0)
    Z = (X - mn) / np.where(mx > mn, mx - mn, 1)
    sd = Z.std(0)
    R = np.nan_to_num(np.corrcoef(Z, rowvar=False))
    C = sd * (1 - R).sum(0)
    return C / C.sum() * 100


def critic_rank(X):  # 정규화 바꿔 보기: 백분위 순위
    Z = np.column_stack([np.argsort(np.argsort(X[:, j])) / (len(X) - 1) for j in range(X.shape[1])])
    return critic(Z)


def col(r, n, c):
    return num(r[n]) if n in ("임대료보증금", "가성비", "건물연식") else num(r["%s_%s" % (n, c)])


def mat(D, g, c, only_rec=False):
    rows = []
    for r in D.values():
        if only_rec and r["추천대상_" + c] != "True":
            continue
        xs = [col(r, n, c) for n in F[g]]
        if all(x is not None for x in xs):
            rows.append(xs)
    return np.array(rows, float)


def rank(xs):
    o = np.argsort(xs, kind="mergesort")
    r = np.empty(len(xs))
    xs = np.asarray(xs)
    s = xs[o]
    i = 0
    while i < len(o):
        j = i
        while j + 1 < len(o) and s[j + 1] == s[i]:
            j += 1
        r[o[i:j + 1]] = (i + j) / 2
        i = j + 1
    return r


def spear(a, b):
    return round(float(np.corrcoef(rank(a), rank(b))[0, 1]), 3)


def rescore(D, c, s_over):
    """그룹 안 비중만 바꿔 총점·반영률 다시 계산 (엔진 score_listing과 같은 식)."""
    p = se.PRESET[c]
    out = {}
    for k, r in D.items():
        fac = {n: col(r, n, c) for g in GROUPS for n in F[g]}
        s = {g: s_over.get(g, p["s"][g]) for g in GROUPS}
        gs = {g: se.wavg([(w, fac[n]) for w, n in zip(s[g], F[g])])[0] for g in GROUPS}
        tot, _ = se.wavg([(p["g"][i], gs[g]) for i, g in enumerate(GROUPS)])
        used = sum(p["g"][i] * w / 100 for i, g in enumerate(GROUPS) for w, n in zip(s[g], F[g]) if fac[n] is not None)
        out[k] = (tot, used, gs)
    return out


B = load("v3")
A = load("v2")
rep = {"조건": "예산·면적 미입력(대구 전체), 점수_v3.csv 인자 점수, 정규화 최소~최대, 부트스트랩 %d회" % N_BOOT,
       "그룹안": {}, "정규화_순위": {}, "추천대상만": {}, "v2_참고": {}, "엔진재현_최대오차": {}, "적용시험": {}}

for c in CATS:
    rep["그룹안"][c], rep["정규화_순위"][c], rep["추천대상만"][c], rep["v2_참고"][c] = {}, {}, {}, {}
    for g in ("비용", "업종적합"):
        X = mat(B, g, c)
        w = critic(X)
        boots = np.array([critic(X[rng.integers(0, len(X), len(X))]) for _ in range(N_BOOT)])
        Z = (X - X.min(0)) / (X.max(0) - X.min(0))
        rep["그룹안"][c][g] = {"인자": F[g], "CRITIC": [round(float(x), 1) for x in w],
                             "가설": se.PRESET[c]["s"][g], "90%구간": [[round(float(np.percentile(boots[:, j], 5)), 1), round(float(np.percentile(boots[:, j], 95)), 1)] for j in range(len(F[g]))],
                             "퍼짐(0~1 표준편차)": [round(float(x), 3) for x in Z.std(0)],
                             "인자끼리상관(피어슨)": round(float(np.corrcoef(X, rowvar=False)[0, 1]), 3), "표본": len(X)}
        rep["정규화_순위"][c][g] = [round(float(x), 1) for x in critic_rank(X)]
        rep["추천대상만"][c][g] = [round(float(x), 1) for x in critic(mat(B, g, c, True))]
        rep["v2_참고"][c][g] = [round(float(x), 1) for x in critic(mat(A, g, c))]

    # 엔진 재현 확인 (가설 비중으로 다시 계산 → 점수_v3 총점과 비교)
    base = rescore(B, c, {})
    err = max(abs(base[k][0] - num(B[k]["총점_" + c])) for k in B if base[k][0] is not None and B[k]["총점_" + c])
    rep["엔진재현_최대오차"][c] = round(err, 3)

    # 적용 시험: CRITIC 비중으로 바꾸면 순위가 얼마나 바뀌나 (비용만 / 업종 적합만 / 둘 다)
    elig = [k for k in B if B[k]["추천대상_" + c] == "True"]
    t0 = sorted(elig, key=lambda k: -base[k][0])
    rep["적용시험"][c] = {}
    cw = {g: [round(x) for x in rep["그룹안"][c][g]["CRITIC"]] for g in ("비용", "업종적합")}
    for name, over in (("비용만", {"비용": cw["비용"]}), ("업종적합만", {"업종적합": cw["업종적합"]}), ("둘다", cw)):
        alt = rescore(B, c, over)
        ok = [k for k in elig if alt[k][1] >= 60]
        t1 = sorted(ok, key=lambda k: -alt[k][0])
        rep["적용시험"][c][name] = {"비중": over, "순위상관": spear([base[k][0] for k in ok], [alt[k][0] for k in ok]),
                                 "상위10_유지": len(set(t0[:10]) & set(t1[:10])), "상위50_유지": len(set(t0[:50]) & set(t1[:50])),
                                 "추천대상_변화": len(ok) - len(elig),
                                 "총점평균변화": round(float(np.mean([alt[k][0] - base[k][0] for k in ok])), 2)}

path = os.path.join(OUT, "D2_비용업종적합_CRITIC_v3.json")
json.dump(rep, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(json.dumps(rep, ensure_ascii=False, indent=1))
