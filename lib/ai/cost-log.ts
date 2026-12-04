// AI 호출 1번을 비용 기록 표(ai_calls)에 남긴다(서버 전용). 토큰 수만 남기고 입력 글은 남기지 않는다.
// 응답을 늦추지 않도록 화면 응답이 끝난 뒤(after) 기록한다. 기록이 실패해도 AI 기능에는 영향이 없다.
import "server-only";
import { after } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import type { AiPurpose, TokenCounts } from "./token-usage";

export function logAiCall(entry: { purpose: AiPurpose; model: string; ok: boolean; tokens: TokenCounts }) {
  const write = async () => {
    try {
      const client = createServiceClient();
      if (!client) return;
      const { error } = await client.rpc("ai_call_log", {
        p_purpose: entry.purpose,
        p_model: entry.model,
        p_ok: entry.ok,
        p_input: entry.tokens.input,
        p_output: entry.tokens.output,
        p_thought: entry.tokens.thought,
      });
      if (error) console.error("[ai] 비용 기록 실패");
    } catch {
      console.error("[ai] 비용 기록 실패");
    }
  };
  try {
    after(write);
  } catch {
    // 요청 밖(스크립트 등)에서 불렸을 때는 바로 기록한다.
    void write();
  }
}
