"""4안 비교 (비중보완.md 6장): 산식 변경 효과와 비중 변경 효과를 나눠 본다. 조건: 예산 · 면적 미입력.

  기준안      S0 · α0 · β0  점수_v2.csv (지금 기본 산식. 공간 11-25 · 입지 11-30 보완은 이미 들어 있음)
  산식 보완안  S1 · α0 · β0  v3 산식(신은혜 새 기준 + 예산 밖 제외 + D7 건물 용도 채움), 비용 · 업종 적합 그룹 안 비중은 옛 가설 70·30 · 40·60
  내부 비중안  S1 · α1 · β0  점수_v3.csv (D2 CRITIC 적용, 지금 v3)
  계층형안    S1 · α1 · β1  β1 후보 두 개: (가) 그룹 점수 CRITIC (나) 동일 25 · 25 · 25 · 25. D3 결정은 "가설 유지"라 참고용

실행: py -I data/scripts/compare_four_options.py   →  09.스코어링/4안비교_v3.json
엔진을 임시 폴더로 돌려서 09.스코어링의 점수 파일은 건드리지 않는다."""
import csv, json, os, subprocess, sys, tempfile
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def run_variant(outdir, s_old, g_json):
    """엔진 v3를 outdir로 실행. s_old=1이면 비용 · 업종 적합 그룹 안 비중을 옛 가설로, g_json이 있으면 그룹 가중치를 바꿈."""
    import io
    import scoring_engine as se
    se.OUT = outdir
    if s_old:
        se.S_V3 = {g: {c: list(se.PRESET[c]["s"][g]) for c in se.CATS} for g in ("비용", "업종적합")}
    if g_json:
        for c, w in json.loads(g_json).items():
            se.PRESET[c]["g"] = w
    sys.argv = ["scoring_engine.py", "--formula", "v3"]

    class Quiet(io.StringIO):
        def reconfigure(self, **k):
            pass
    sys.stdout = Quiet()
    se.main()


if len(sys.argv) > 1 and sys.argv[1] == "run":
    run_variant(sys.argv[2], int(sys.argv[3]), sys.argv[4] if len(sys.argv) > 4 else "")
    sys.exit()

sys.stdout.reconfigure(encoding="utf-8")
import scoring_engine as se  # noqa: E402

OUT, CATS, GROUPS, num = se.OUT, se.CATS, se.GROUPS, se.num
load = lambda p: {r["매물번호"]: r for r in csv.DictReader(open(p, encoding="utf-8-sig"))}


def critic(X):
    mn, mx = X.min(0), X.max(0)
    Z = (X - mn) / np.where(mx > mn, mx - mn, 1)
    C = Z.std(0) * (1 - np.nan_to_num(np.corrcoef(Z, rowvar=False))).sum(0)
    return C / C.sum() * 100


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
tmp = tempfile.mkdtemp(prefix="4안_")
D = {"기준안": load(os.path.join(OUT, "점수_v2.csv")), "내부비중안": load(os.path.join(OUT, "점수_v3.csv"))}


def variant(name, s_old, g=None):
    d = os.path.join(tmp, name)
    os.makedirs(d)
    subprocess.run([sys.executable, "-I", os.path.abspath(__file__), "run", d, str(s_old)] + ([json.dumps(g, ensure_ascii=False)] if g else []), check=True)
    return load(os.path.join(d, "점수_v3.csv"))


D["산식보완안"] = variant("산식보완안", 1)
# β1 후보 (가): 내부 비중안 그룹 점수 4개로 CRITIC (네 그룹 값이 다 있는 매물)
g_critic = {}
for c in CATS:
    X = np.array([[num(r["%s_%s" % (g, c)]) for g in GROUPS] for r in D["내부비중안"].values()
                  if all(r["%s_%s" % (g, c)] for g in GROUPS)], float)
    w = critic(X)
    w = [int(round(x)) for x in w]
    w[int(np.argmax(w))] += 100 - sum(w)
    g_critic[c] = w
D["계층형안_CRITIC"] = variant("계층형안_CRITIC", 0, g_critic)
D["계층형안_동일"] = variant("계층형안_동일", 0, {c: [25, 25, 25, 25] for c in CATS})

ORDER = ["기준안", "산식보완안", "내부비중안", "계층형안_CRITIC", "계층형안_동일"]
STEPS = [("기준안", "산식보완안", "산식 변경 효과"), ("산식보완안", "내부비중안", "그룹 안 비중(D2) 효과"),
         ("내부비중안", "계층형안_CRITIC", "그룹 가중치 CRITIC 효과(참고)"), ("내부비중안", "계층형안_동일", "그룹 가중치 동일 비중 효과(참고)"),
         ("기준안", "내부비중안", "합계: 기준안 → 지금 v3")]


def elig(X, c):
    return [k for k in X if X[k]["추천대상_" + c] == "True"]


def tops(X, c):
    return sorted(elig(X, c), key=lambda k: -num(X[k]["총점_" + c]))


def compare(A, B, c):
    ea, eb = set(elig(A, c)), set(elig(B, c))
    ok = sorted(ea & eb)
    ta, tb = tops(A, c), tops(B, c)
    return {"순위상관": spear([num(A[k]["총점_" + c]) for k in ok], [num(B[k]["총점_" + c]) for k in ok]),
            "상위10_유지": len(set(ta[:10]) & set(tb[:10])), "상위50_유지": len(set(ta[:50]) & set(tb[:50])),
            "총점평균변화": round(float(np.mean([num(B[k]["총점_" + c]) - num(A[k]["총점_" + c]) for k in ok])), 2),
            "추천_편입": len(eb - ea), "추천_탈락": len(ea - eb)}


def profile(X, c):
    t = tops(X, c)
    gu = {}
    for k in t[:50]:
        gu[X[k]["구"]] = gu.get(X[k]["구"], 0) + 1
    big = max(gu.items(), key=lambda kv: kv[1])
    e = elig(X, c)
    tot = [num(X[k]["총점_" + c]) for k in e]
    # 그룹 실제 영향: 그룹 점수와 총점의 순위 상관 (Becker 외 2017 "비중 ≠ 실제 영향")
    infl = {}
    for g in GROUPS:
        pr = [(num(X[k]["%s_%s" % (g, c)]), num(X[k]["총점_" + c])) for k in e if X[k]["%s_%s" % (g, c)]]
        infl[g] = spear(*zip(*pr))
    return {"추천대상": len(e), "반영률_중앙값": round(float(np.median([num(X[k]["반영률_" + c]) for k in X])), 1),
            "총점_p50": round(float(np.median(tot)), 1), "총점_p90": round(float(np.percentile(tot, 90)), 1),
            "상위50_최다구": "%s %d" % big, "그룹_실제영향": infl}


rep = {"조건": "예산 · 면적 미입력, 8개 업종 대분류, 추천 대상끼리 비교",
       "안": {"기준안": "점수_v2 (S0 · α0 · β0)", "산식보완안": "v3 산식 + 옛 그룹 안 비중 (S1 · α0 · β0)",
              "내부비중안": "점수_v3 = v3 산식 + D2 CRITIC (S1 · α1 · β0)",
              "계층형안_CRITIC": "S1 · α1 · β1(그룹 점수 CRITIC)", "계층형안_동일": "S1 · α1 · β1(25 · 25 · 25 · 25)"},
       "그룹가중치": {"가설(β0)": {c: se.PRESET[c]["g"] for c in CATS}, "CRITIC(β1 가)": g_critic},
       "단계별_변화": {lab: {c: compare(D[a], D[b], c) for c in CATS} for a, b, lab in STEPS},
       "안별_모습": {n: {c: profile(D[n], c) for c in CATS} for n in ORDER}}
path = os.path.join(OUT, "4안비교_v3.json")
json.dump(rep, open(path, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("작성:", path)
for lab, v in rep["단계별_변화"].items():
    print("\n[%s]" % lab)
    for c, x in v.items():
        print(" ", c, x)
print("\nCRITIC 그룹가중치", g_critic)
for n in ORDER:
    print("\n<%s>" % n)
    for c, x in rep["안별_모습"][n].items():
        print(" ", c, x)
