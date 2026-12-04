// 개선 후보 묶기(주 1회) Gemini 묶기 (서버 전용). candidates.ts의 가짜 묶기와 같은 모양(Grouper)이다.
// 11/30 함께 정함:
// - 별로예요 리뷰만 Gemini가 평가 화면의 6개 사유로 묶는다.
// - 좋아요 리뷰와 긴급 3종(결제 오류·개인정보·서비스 장애)은 Gemini에 보내지 않고 "묶지 않음"으로 둔다.
//   (좋아요는 주간 분석 결과의 좋아요 비율로 보고, 긴급 3종은 DB가 저장 즉시 긴급 후보로 올린다)
// - 주 1회 작업이라 30초 기다리고, 실패하면 1번 더 묻는다.
// - 평가 정보를 못 읽거나 Gemini가 끝내 실패하면 아무것도 저장하지 않는다 → 다음 주에 다시 묶는다. onFail로 실패를 알린다(관리자 메일용).
import "server-only";
import { askGeminiJson, GEMINI_MODEL } from "@/lib/ai/gemini";
import { createServiceClient } from "@/lib/supabase/service";
import type { Grouper } from "./candidates";
import { buildGroupInput, buildGroupSystem, GROUP_SCHEMA, parseGroupAnswer, splitForGrouping } from "./gemini-group-parts";

export function geminiGrouper(onFail?: () => void): Grouper {
  return {
    provider: "gemini",
    isTest: false,
    group: async (items) => {
      if (!items.length) return [];

      // 리뷰마다 평가(좋아요/별로예요)와 긴급 표시만 읽는다. 글·회원 정보는 읽지 않는다.
      const service = createServiceClient();
      if (!service) {
        onFail?.();
        return [];
      }
      const { data, error } = await service
        .from("listing_feedback")
        .select("id, rating, urgent_kind")
        .in(
          "id",
          items.map((item) => item.id),
        );
      if (error || !data) {
        onFail?.();
        return [];
      }

      const { send, skip } = splitForGrouping(items, data as { id: string; rating: string | null; urgent_kind: string | null }[]);
      const skipped = skip.map((id) => ({ id, group: null }));
      if (!send.length) return skipped;

      const answer = await askGeminiJson({
        model: GEMINI_MODEL,
        system: buildGroupSystem(),
        user: buildGroupInput(send),
        schema: GROUP_SCHEMA as unknown as Record<string, unknown>,
        timeoutMs: 30_000,
        retries: 1,
        purpose: "improvement_group",
      });
      // Gemini가 끝내 실패하면 이 묶음 전체를 저장하지 않는다(다음 주에 다시).
      if (!answer.ok) {
        onFail?.();
        return [];
      }
      return [...skipped, ...parseGroupAnswer(answer.data, send)];
    },
  };
}
