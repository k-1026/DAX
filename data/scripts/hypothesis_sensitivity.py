"""아직 가설인 값 3개의 민감도 (2026-12-01). 산식 기준본 v3, 예산 · 면적 미입력.

  ① 반영률 기준 60   : 기준을 50 · 60 · 2/3 · 70 · 80 · 90 · 100으로 바꾸면 추천 대상이 몇 건 바뀌나, 60~80 사이 매물은 무엇이 비었나
  ② 용도 일치도 점수 : 명시 · 다용도 · 그 밖 = 100 · 50 · 25 대신 다른 후보로 바꾸면 순위가 얼마나 흔들리나
  ③ 업종별 그룹 가중치: 그룹 하나를 ±10%p (나머지는 비율대로 줄이거나 늘림) 바꾸면 순위가 얼마나 흔들리나

실행: py -I data/scripts/hypothesis_sensitivity.py   →  09.스코어링/가설값_민감도_1201.json
엔진을 임시 폴더로 돌려서 09.스코어링의 점수 파일은 건드리지 않는다 (방식은 compare_four_options.py와 같음)."""
import csv, io, json, os, subprocess, sys, tempfile
from collections import Counter
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def run_variant(outdir, spec):
    """엔진 v3를 outdir로 실행. spec: {"use": [명시, 다용도, 그 밖]} 또는 {"g": {업종: [4개]}}"""
    import scoring_engine as se
    se.OUT = outdir
    if "use" in spec:
        a, b, c = spec["use"]
        se.USE_SCORE_V3 = {"명시": a, "다용도": b, "그 밖": c}
    for cat, w in spec.get("g", {}).items():
        se.PRESET[cat]["g"] = w
    sys.argv = ["scoring_engine.py", "--formula", "v3"] + spec.get("args", [])

    class Quiet(io.StringIO):
        def reconfigure(self, **k):
            pass
    sys.stdout = Quiet()
    se.main()


if len(sys.argv) > 1 and sys.argv[1] == "run":
    run_variant(sys.argv[2], json.loads(sys.argv[3]))
    sys.exit()

sys.stdout.reconfigure(encoding="utf-8")
import scoring_engine as se  # noqa: E402

OUT, CATS, GROUPS, num = se.OUT, se.CATS, se.GROUPS, se.num
load = lambda p: {r["매물번호"]: r for r in csv.DictReader(open(p, encoding="utf-8-sig"))}
BASE = load(os.path.join(OUT, "점수_v3.csv"))
LIST = {L["매물번호"]: L for L in csv.DictReader(open(se.LISTING_CSV, encoding="utf-8-sig"))}
tmp = tempfile.mkdtemp(prefix="가설민감도_")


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
elig = lambda X, c: [k for k in X if X[k]["추천대상_" + c] == "True"]
tops = lambda X, c: sorted(elig(X, c), key=lambda k: (-num(X[k]["총점_" + c]), k))


def compare(A, B, c):
    ok = sorted(set(elig(A, c)) & set(elig(B, c)))
    ta, tb = tops(A, c), tops(B, c)
    return {"순위상관": spear([num(A[k]["총점_" + c]) for k in ok], [num(B[k]["총점_" + c]) for k in ok]),
            "상위10_유지": len(set(ta[:10]) & set(tb[:10])), "상위50_유지": len(set(ta[:50]) & set(tb[:50]))}


def variant(name, spec):
    d = os.path.join(tmp, name)
    os.makedirs(d)
    subprocess.run([sys.executable, "-I", os.path.abspath(__file__), "run", d, json.dumps(spec, ensure_ascii=False)], check=True)
    return load(os.path.join(d, "점수_v3.csv"))


def summary(per):
    """업종 8개 결과 → 가장 나쁜 값 · 중앙값"""
    keys = ("순위상관", "상위10_유지", "상위50_유지")
    return {k: {"최저": min(per[c][k] for c in CATS), "중앙값": float(np.median([per[c][k] for c in CATS]))} for k in keys}


R = {"조건": "산식 기준본 v3, 예산 · 면적 미입력. 비교 기준 = 점수_v3.csv",
     "지표": "순위상관 = 두 안 모두 추천 대상인 매물의 총점 순위 상관(스피어만), 상위10 · 50 유지 = 원래 상위 N곳 중 남은 곳 수"}

# ---------------------------------------------------------------- ① 반영률 기준
coord = {k: se.has_coord(LIST[k]) for k in BASE}
TH = [50, 60, 200 / 3, 70, 80, 90, 100]
cov = {}
for c in CATS:
    vals = [num(BASE[k]["반영률_" + c]) for k in BASE if coord[k]]
    row = {}
    for t in TH:
        row["%.1f" % t if t % 1 else str(int(t))] = sum(1 for v in vals if v is not None and v >= t - 1e-9)
    gaps = sorted({round(v, 1) for v in vals if v is not None and v < 100})
    cov[c] = {"좌표있는_매물": len(vals), "기준별_추천대상수": row, "100_미만_반영률_값": gaps,
              "반영률_분포": dict(Counter("100" if v >= 100 else ("80~100" if v >= 80 else ("60~80" if v >= 60 else "60 미만")) for v in vals))}
# 60~80 구간 매물은 무엇이 비었나 (업종 공통 인자 기준)
mid = {}
for c in CATS:
    for k in BASE:
        v = num(BASE[k]["반영률_" + c])
        if coord[k] and v is not None and 60 <= v < 100:
            miss = tuple(f for f in ("층", "면적적합도", "교통", "상권활성도", "배후수요", "용도일치도", "건물용도")
                         if BASE[k].get(f + "_" + c, "") == "") + tuple(f for f in ("임대료보증금", "가성비", "건물연식") if BASE[k].get(f, "") == "")
            mid.setdefault(c, Counter())[" · ".join(miss) or "(없음)"] += 1
nocoord = sum(1 for k in BASE if not coord[k])
# 예산을 넣었을 때도 같은가 (월세 300만 · 보증금 3,000만 · 면적 33~165㎡, 데모 예시와 같은 크기)
BUD = variant("budget", {"args": ["--rent", "300", "--deposit", "3000", "--min-area", "33", "--max-area", "165"]})
bud = {}
for c in CATS:
    vals = [num(BUD[k]["반영률_" + c]) for k in BUD if coord[k] and BUD[k]["반영률_" + c] != ""]
    bud[c] = {"반영률_최저": min(vals), "60_이상": sum(v >= 60 for v in vals), "80_이상": sum(v >= 80 for v in vals),
              "추천대상": sum(BUD[k]["추천대상_" + c] == "True" for k in BUD)}
R["반영률"] = {"업종별": cov, "100_미만_매물의_빈_인자": {c: dict(v.most_common(6)) for c, v in mid.items()},
              "좌표없음_제외": nocoord, "예산입력_예시": {"조건": "월세 300 · 보증금 3,000(만 원) · 면적 33~165㎡", "업종별": bud}}

# ---------------------------------------------------------------- ② 용도 일치도 점수값
USE_ALT = {"100·50·25 (지금)": [100, 50, 25], "100·60·30": [100, 60, 30], "100·67·33 (같은 간격)": [100, 200 / 3, 100 / 3],
           "100·75·50 (약하게)": [100, 75, 50], "100·50·0 (강하게)": [100, 50, 0], "100·25·25 (다용도 = 그 밖)": [100, 25, 25]}
use = {}
for name, v in USE_ALT.items():
    if name.endswith("(지금)"):
        continue
    X = variant("use_" + str(len(use)), {"use": v})
    per = {c: compare(BASE, X, c) for c in CATS}
    use[name] = {"업종별": per, "요약": summary(per)}
judg = Counter()
for k in BASE:
    for c in CATS:
        judg[(c, num(BASE[k]["용도일치도_" + c]))] += 1
R["용도일치도"] = {"후보": use, "지금_점수_분포": {c: {"명시 100": judg[(c, 100)], "다용도 50": judg[(c, 50)], "그 밖 25": judg[(c, 25)]} for c in CATS}}

# ---------------------------------------------------------------- ③ 업종별 그룹 가중치 ±10%p
def shift(w, gi, d):
    """그룹 gi를 d만큼 바꾸고 나머지는 원래 비율대로 맞춰 합 100 (정수 반올림, 차이는 가장 큰 나머지 그룹에)"""
    nw = max(0, min(100, w[gi] + d))
    rest = sum(w) - w[gi]
    out = [nw if i == gi else w[i] * (100 - nw) / rest for i in range(4)]
    out = [int(round(x)) for x in out]
    j = max((i for i in range(4) if i != gi), key=lambda i: out[i])
    out[j] += 100 - sum(out)
    return out


grp = {}
for gi, g in enumerate(GROUPS):
    for d in (+10, -10):
        spec = {"g": {c: shift(se.PRESET[c]["g"], gi, d) for c in CATS}}
        X = variant("g_%d_%d" % (gi, d), spec)
        per = {c: compare(BASE, X, c) for c in CATS}
        grp["%s %+d" % (g, d)] = {"가중치": spec["g"], "업종별": per, "요약": summary(per)}
R["그룹가중치"] = {"지금": {c: se.PRESET[c]["g"] for c in CATS}, "그룹순서": GROUPS, "후보": grp}

p = os.path.join(OUT, "가설값_민감도_1201.json")
json.dump(R, open(p, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("저장:", p)
for name, v in use.items():
    print("용도", name, v["요약"])
for name, v in grp.items():
    print("그룹", name, v["요약"])
print(json.dumps({c: (cov[c]["기준별_추천대상수"], cov[c]["반영률_분포"], cov[c]["100_미만_반영률_값"][:12]) for c in CATS}, ensure_ascii=False))
print(json.dumps(R["반영률"]["100_미만_매물의_빈_인자"], ensure_ascii=False))
