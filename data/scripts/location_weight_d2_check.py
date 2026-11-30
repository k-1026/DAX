"""D2 (가) 역할 나눔 근거 보강 검증 (2026-11-30). 엔진은 바꾸지 않는다.

리뷰에서 받은 네 가지 지적을 차례로 확인한다.
  ① 척도: 세 인자 점수의 범위·흩어짐. 43·28·29는 "점수 1점당 임대료 계수"에 비례한 값.
     표준화 계수(계수 × 표준편차) 비율도 같이 내서 두 해석의 차이를 보임
  ② 별도 표본에서도 비슷한가
     (a) 건물 단위 반반 나누기 200회: 한쪽 반에서 비중을 추정하고, 다른 반에서 40·30·30이 지금 가설보다 임대료를 잘 따라가는지
     (b) 별도 자료: 국토부 상업업무용 매매 실거래 4,559건(지번이 가려져 좌표 없음 → 법정동 평균 입지 점수). 동 사이 차이로 비중 방향 확인
  ③ 교육·의료 예외: 같은 자료로 고르고 평가한 문제 → 라벨 매물 반반 나누기 500회. 한쪽 반에서 (가)·(나) 중 나은 안을 고르고,
     다른 반에서 그 우위가 다시 나오는지. 교육 배후 수요 비중 30 ~ 60 민감도
  ④ 상위 후보: 라벨 상위 10 · 20 · 50 적중률, 구별 상위 10, AUC (지금 대비, (나) 대비 부트스트랩 95%)
     + 실제 추천 순위(4개 그룹 총점, 추천 대상 매물)의 상위 10 · 50 중복률

출력  09.스코어링/입지_그룹안비중_D2_검증.json
실행  py -I data/scripts/location_weight_d2_check.py
"""
import csv
import json
import math
import os
import sys
from collections import Counter

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import age_trade_check as atc  # noqa: E402
import building_age_review as bar  # noqa: E402
import location_demand_topk as ldt  # noqa: E402
import location_subway_review as ls  # noqa: E402
import location_weight_d2 as d2  # noqa: E402
import scoring_engine as se  # noqa: E402

OUT = os.path.join(se.OUT, "입지_그룹안비중_D2_검증.json")
SEED = 20261130
W_MARKET = [40, 30, 30]
ROLE = {"교육": [30, 20, 50], "의료": [25, 25, 50]}
HYP = {"30·40·30 (식음료·소매·뷰티 지금)": [30, 40, 30], "25·25·50 (교육·의료·운동 지금)": [25, 25, 50],
       "40·40·20 (공연문화 지금)": [40, 40, 20], "50·20·30 (사무업무 지금)": [50, 20, 30], "33·33·33 (같은 비중)": [100 / 3, 100 / 3, 100 / 3]}
NAMES = ["교통", "상권활성도", "배후수요"]
B = 1000


def w_of(coef):
    c = np.maximum(coef, 0)
    return c / c.sum() * 100 if c.sum() > 0 else np.full(3, 100 / 3)


def ols(X, y):
    b, *_ = np.linalg.lstsq(X, y, rcond=None)
    u = y - X @ b
    return b, float(u @ u)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ctx = d2.build()
    recs, use, v2, F_all, hi, X0, y, cl, Fc = (ctx[k] for k in ("recs", "use", "v2", "F_all", "hi", "X0", "y", "cl", "Fc"))
    n_h = len(y)
    out = {"meta": {"작성": "2026-11-30", "임대료_표본": n_h, "기준_비중": W_MARKET, "역할나눔_예외": ROLE}}

    # ---------------- ① 척도
    Xf = np.hstack([Fc / 100, X0])
    b, s, r2, G = bar.ols_cluster(Xf, y, cl)
    coef = b[:3] / 100                                    # 점수 1점당 log 임대료
    sd = Fc.std(0)
    std_coef = coef * sd
    out["①척도"] = {
        "점수_범위": {nm: [round(float(Fc[:, j].min()), 1), round(float(Fc[:, j].max()), 1)] for j, nm in enumerate(NAMES)},
        "점수_표준편차": {nm: round(float(sd[j]), 2) for j, nm in enumerate(NAMES)},
        "점수1점당_임대료_%": {nm: round(100 * (math.exp(coef[j]) - 1), 2) for j, nm in enumerate(NAMES)},
        "점수1점당_95%": {nm: [round(100 * (math.exp(coef[j] - 1.96 * s[j] / 100) - 1), 2), round(100 * (math.exp(coef[j] + 1.96 * s[j] / 100) - 1), 2)] for j, nm in enumerate(NAMES)},
        "1점당_계수_비율(우리 비중)": [round(float(x), 1) for x in w_of(coef)],
        "표준화_계수_비율(1표준편차당)": [round(float(x), 1) for x in w_of(std_coef)],
        "1표준편차당_임대료_%": {nm: round(100 * (math.exp(std_coef[j]) - 1), 1) for j, nm in enumerate(NAMES)},
        "읽는법": "합성 점수 = Σ 비중 × 점수(점)이므로, 합성이 임대료를 가장 잘 따라가는 비중은 1점당 계수 비율. 표준화 비율은 '실제 흩어짐까지 친 영향력'으로 해석이 다름",
    }
    print("①", json.dumps(out["①척도"], ensure_ascii=False))

    # ---------------- ② (a) 건물 단위 반반 나누기
    groups = {}
    for i, g in enumerate(cl):
        groups.setdefault(g, []).append(i)
    gl = list(groups.values())
    rng = np.random.default_rng(SEED)
    cands = {"40·30·30 (시장)": W_MARKET, **HYP}
    wa, wins, daic = [], Counter(), {k: [] for k in cands}
    for _ in range(200):
        side = rng.integers(0, 2, len(gl))
        A = np.concatenate([gl[j] for j in range(len(gl)) if side[j] == 0])
        Bh = np.concatenate([gl[j] for j in range(len(gl)) if side[j] == 1])
        bA, _ = ols(Xf[A], y[A])
        wa.append(w_of(bA[:3]))
        # B 반: 비중 고정한 합성 점수 하나 + 통제 변수, 고정효과는 B 안에서 추정
        keep = X0[Bh].any(0)
        X0b = X0[Bh][:, keep]
        rss = {}
        for nm, w in cands.items():
            sc = d2.combine(Fc[Bh], w)
            rss[nm] = ols(np.hstack([sc[:, None] / 100, X0b]), y[Bh])[1]
        nb = len(Bh)
        base = rss["40·30·30 (시장)"]
        for nm in cands:
            daic[nm].append(nb * math.log(rss[nm] / base))
        wins[min(rss, key=rss.get)] += 1
    wa = np.array(wa)
    out["②a_반반나누기_200회"] = {
        "A반_추정비중_중앙값": [round(float(x), 1) for x in np.median(wa, 0)],
        "A반_추정비중_90%": [[round(float(x), 1) for x in np.percentile(wa[:, j], [5, 95])] for j in range(3)],
        "B반_ΔAIC_중앙값(40·30·30 대비, 양수 = 40·30·30이 나음)": {nm: round(float(np.median(v)), 1) for nm, v in daic.items() if nm != "40·30·30 (시장)"},
        "B반_40·30·30이_더_나은_비율": {nm: round(float(np.mean(np.array(v) > 0)), 3) for nm, v in daic.items() if nm != "40·30·30 (시장)"},
        "B반_가장_잘_맞은_후보_횟수": dict(wins),
    }
    print("②a", json.dumps(out["②a_반반나누기_200회"], ensure_ascii=False))

    # ---------------- ② (b) 매매 실거래 (동 평균 입지 점수)
    dong_scores = {}
    for i, L in enumerate(recs):
        dong_scores.setdefault((L["구"], L["법정동"]), []).append(i)
    Fc_all = np.column_stack([F_all["식음료"][:, 0], F_all["식음료"][:, 1], F_all["식음료"][:, 2]])   # 식음료 = 공통 곡선 3개
    dmean = {k: np.nanmean(Fc_all[v], 0) for k, v in dong_scores.items() if len(v) >= 5}
    raw = list(csv.DictReader(open(atc.SRC, encoding="utf-8-sig", newline="")))
    tr = []
    for r in raw:
        if r.get("cdealType", "").strip() or r.get("shareDealingType", "").strip():
            continue
        by, dy, ar, amt = atc.num(r["buildYear"]), atc.num(r["dealYear"]), atc.num(r["buildingAr"]), atc.num(r["dealAmount"])
        key = (r["sggNm"], r["umdNm"])
        if not by or not dy or not ar or not amt or ar <= 0 or dy - by < 0 or key not in dmean:
            continue
        r["_age"], r["_ar"], r["_amt"] = dy - by, ar, amt
        tr.append(r)
    cats = {"구": sorted({r["sggNm"] for r in tr}), "연도": sorted({r["dealYear"] for r in tr}), "용도지역": sorted({r["landUse"] for r in tr}),
            "용도": sorted({r["buildingUse"] for r in tr}), "유형": sorted({r["buildingType"] for r in tr}), "층": ["1층", "2층", "3층이상", "지하", "없음"]}
    ka = len(bar.LABELS) - 1
    cols = 3 + ka + 1
    offs = {}
    for nm, lv in cats.items():
        offs[nm] = cols
        cols += len(lv) - (0 if nm == "구" else 1)
    X = np.zeros((len(tr), cols))
    yt = np.zeros(len(tr))
    clt = []
    for i, r in enumerate(tr):
        X[i, :3] = dmean[(r["sggNm"], r["umdNm"])] / 100
        j = bar.age_bin(r["_age"])
        if j:
            X[i, 3 + j - 1] = 1
        X[i, 3 + ka] = math.log(r["_ar"])
        vals = {"구": r["sggNm"], "연도": r["dealYear"], "용도지역": r["landUse"], "용도": r["buildingUse"], "유형": r["buildingType"], "층": atc.fband(r["floor"])}
        for nm, lv in cats.items():
            idx = lv.index(vals[nm])
            if nm == "구":
                X[i, offs[nm] + idx] = 1
            elif idx:
                X[i, offs[nm] + idx - 1] = 1
        yt[i] = math.log(r["_amt"] / r["_ar"])
        clt.append((r["sggNm"], r["umdNm"]))
    bt, st, r2t, Gt = bar.ols_cluster(X, yt, clt)
    ct = bt[:3] / 100
    out["②b_매매실거래"] = {
        "거래": len(tr), "법정동": Gt, "R2": round(float(r2t), 3), "식": "log(거래금액 ÷ 건물면적) = 동 평균 입지 점수 3개 + 연식 구간 + log 면적 + 구 + 연도 + 용도지역 + 건물 용도 + 집합/일반 + 층",
        "점수1점당_가격_%": {nm: round(100 * (math.exp(ct[j]) - 1), 2) for j, nm in enumerate(NAMES)},
        "95%": {nm: [round(100 * (math.exp(ct[j] - 1.96 * st[j] / 100) - 1), 2), round(100 * (math.exp(ct[j] + 1.96 * st[j] / 100) - 1), 2)] for j, nm in enumerate(NAMES)},
        "1점당_계수_비율": [round(float(x), 1) for x in w_of(ct)],
        "한계": "지번이 가려져 매물별 좌표가 없음 → 동 평균 점수(매물 5건 이상 동만). 동 사이 차이만 봄(월세 헤도닉은 동 안 차이). 매매·월세는 다른 시장",
    }
    print("②b", json.dumps(out["②b_매매실거래"], ensure_ascii=False))

    # ---------------- ③·④ 라벨 매물
    labeled = np.array([i for i, L in enumerate(recs) if use[L["매물번호"]]["cats"]])
    keys = [recs[i]["매물번호"] for i in labeled]
    gu = np.array([recs[i]["구"] for i in labeled])
    n = len(labeled)

    def total(c, loc, ks):
        g = se.PRESET[c]["g"]
        parts = [(g[gi], np.array([se.num(v2[k].get(nm + "_" + c)) if k in v2 else None for k in ks], dtype=float)) for gi, nm in enumerate(["비용", "공간"])]
        parts.append((g[2], loc))
        return sum(w * np.nan_to_num(x) for w, x in parts) / sum(w * (~np.isnan(x)) for w, x in parts)

    def gu10(s_, y_, g_):
        return ldt.gu_prec(s_, y_, g_)[0]

    fns = {"AUC": lambda s_, y_, g_: ls.fast_auc(s_, y_), "상위10": lambda s_, y_, g_: ldt.prec_at(s_, y_, 10),
           "상위20": lambda s_, y_, g_: ldt.prec_at(s_, y_, 20), "상위50": lambda s_, y_, g_: ldt.prec_at(s_, y_, 50), "구별상위10": gu10}
    boot = [rng.integers(0, n, n) for _ in range(B)]
    lab_res, split_res, sens = {}, {}, {}
    for c in se.CATS:
        F = F_all[c][labeled]
        yl = np.array([1 if c in use[k]["cats"] else 0 for k in keys])
        w_ga = ROLE.get(c, W_MARKET)
        cs = {"지금": list(se.PRESET[c]["s"]["입지"]), "(가)": w_ga, "(나)": W_MARKET}
        sc = {nm: total(c, d2.combine(F, w), keys) for nm, w in cs.items()}
        r = {"비중": cs, "무작위": round(float(yl.mean()), 3)}
        for nm in cs:
            r[nm] = {m: round(f(sc[nm], yl, gu), 3) for m, f in fns.items()}
        for a_, b_ in (("(가)", "지금"), ("(가)", "(나)")):
            if cs[a_] == cs[b_]:
                continue
            ci = {}
            for m, f in fns.items():
                d = [f(sc[a_][ii], yl[ii], gu[ii]) - f(sc[b_][ii], yl[ii], gu[ii]) for ii in boot]
                lo_, hi_ = float(np.quantile(d, .025)), float(np.quantile(d, .975))
                ci[m] = [round(float(np.median(d)), 3), round(lo_, 3), round(hi_, 3), "오름" if lo_ > 0 else ("내림" if hi_ < 0 else "구분 안 됨")]
            r[a_ + " − " + b_ + " (중앙값, 95%)"] = ci
        lab_res[c] = r
        # ③ 교육·의료: 반반 나누기 500회
        if c in ROLE:
            rep = {m: [] for m in ("AUC", "구별상위10", "상위50")}
            pick = Counter()
            for _ in range(500):
                half = rng.permutation(n) < n // 2
                A, Bm = half, ~half
                da = {m: fns[m](sc["(가)"][A], yl[A], gu[A]) - fns[m](sc["(나)"][A], yl[A], gu[A]) for m in rep}
                db = {m: fns[m](sc["(가)"][Bm], yl[Bm], gu[Bm]) - fns[m](sc["(나)"][Bm], yl[Bm], gu[Bm]) for m in rep}
                choose = "(가)" if (da["구별상위10"], da["AUC"]) > (0, 0) or (da["구별상위10"] > 0) or (da["구별상위10"] == 0 and da["AUC"] > 0) else "(나)"
                pick[choose] += 1
                for m in rep:
                    rep[m].append((choose, db[m]))
            split_res[c] = {
                "A반에서_고른_안": dict(pick),
                "B반_(가)−(나)_중앙값": {m: round(float(np.median([d for _, d in v])), 3) for m, v in rep.items()},
                "B반_(가)가_나은_비율": {m: round(float(np.mean([d > 0 for _, d in v])), 3) for m, v in rep.items()},
                "B반_(가)가_못한_비율": {m: round(float(np.mean([d < 0 for _, d in v])), 3) for m, v in rep.items()},
                "A에서_(가)_고른_뒤_B에서도_(가)가_나은_비율(구별상위10)": round(float(np.mean([d > 0 for ch, d in rep["구별상위10"] if ch == "(가)"])) if pick["(가)"] else float("nan"), 3),
            }
        if c == "교육":
            for wd in range(30, 65, 5):
                rest = 100 - wd
                w = [rest * 4 / 7, rest * 3 / 7, wd]
                s_ = total(c, d2.combine(F, w), keys)
                sens["배후수요 %d (교통 %.0f · 활성도 %.0f)" % (wd, w[0], w[1])] = {m: round(f(s_, yl, gu), 3) for m, f in fns.items()}
        print("\n==", c, {nm: r[nm] for nm in cs})
        for k_, v_ in r.items():
            if "−" in k_:
                print("  ", k_, {m: v_[m][3] for m in v_})
        if c in split_res:
            print("   반반", split_res[c])
    out["④라벨_상위후보"] = lab_res
    out["③반반나누기_500회"] = split_res
    out["③교육_배후수요비중_민감도"] = sens

    # ---------------- ④ 실제 추천 순위 중복률 (4개 그룹 총점, 추천 대상 매물)
    allk = [L["매물번호"] for L in recs]
    overlap = {}
    for c in se.CATS:
        ok = np.array([k in v2 and v2[k].get("추천대상_" + c) == "True" for k in allk])
        idx = np.where(ok)[0]
        ks = [allk[i] for i in idx]
        g = se.PRESET[c]["g"]
        other = [np.array([se.num(v2[k].get(nm + "_" + c)) for k in ks], dtype=float) for nm in ("비용", "공간", "업종적합")]

        def full(w):
            loc = d2.combine(F_all[c][idx], w)
            parts = [(g[0], other[0]), (g[1], other[1]), (g[2], loc), (g[3], other[2])]
            return sum(wt * np.nan_to_num(x) for wt, x in parts) / sum(wt * (~np.isnan(x)) for wt, x in parts)

        cs = {"지금": list(se.PRESET[c]["s"]["입지"]), "(가)": ROLE.get(c, W_MARKET), "(나)": W_MARKET}
        rk = {nm: np.argsort(-full(w), kind="mergesort") for nm, w in cs.items()}
        o = {"매물": int(ok.sum())}
        for a_, b_ in (("(가)", "지금"), ("(가)", "(나)")):
            o[a_ + " vs " + b_] = {"상위%d_중복" % K: round(len(set(rk[a_][:K]) & set(rk[b_][:K])) / K, 2) for K in (10, 50)}
        overlap[c] = o
    out["④추천순위_중복률"] = overlap
    print("\n④중복", json.dumps(overlap, ensure_ascii=False))
    json.dump(out, open(OUT, "w", encoding="utf-8", newline="\n"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    sys.exit(main())
