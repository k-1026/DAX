// 리뷰 분류(주 1회) Gemini 분류기 (서버 전용). analysis.ts의 가짜 분류기와 같은 모양(Classifier)이다.
// 리뷰는 저장할 때 이미 개인정보를 가린 글이다(supabase/migrations/20261119000600_listing_feedback.sql).
// 주 1회 작업이라 30초 기다리고, 실패하면 1번 더 묻는다(11/30 함께 정함).
// 그래도 실패하면 빈 결과를 돌려준다 → 이번 주에는 저장되지 않고 다음 주에 다시 분류한다. onFail로 실패를 알린다(관리자 메일용).
import "server-only";
import { askGeminiJson, GEMINI_CHECK_MODEL } from "@/lib/ai/gemini";
import type { Classifier } from "./analysis";
import { buildClassifyInput, buildClassifySystem, CLASSIFY_SCHEMA, parseClassifyAnswer } from "./gemini-classify-parts";

/** model: Gemini 모델 이름, provider: DB가 "이 분류기가 이미 분류했는지" 기억하는 이름 */
export function geminiClassifier(model: string, provider: string, onFail?: () => void): Classifier {
  return {
    provider,
    model,
    isTest: false,
    classify: async (items) => {
      if (!items.length) return [];
      const answer = await askGeminiJson({
        model,
        system: buildClassifySystem(),
        user: buildClassifyInput(items),
        schema: CLASSIFY_SCHEMA as unknown as Record<string, unknown>,
        timeoutMs: 30_000,
        retries: 1,
        // 2차 확인용 모델이면 비용 기록에서 따로 본다.
        purpose: model === GEMINI_CHECK_MODEL ? "review_check" : "review_classify",
      });
      if (!answer.ok) {
        onFail?.();
        return [];
      }
      return parseClassifyAnswer(answer.data, items);
    },
  };
}
