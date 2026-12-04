// 매물 상세 "점수 근거" (서버 전용). 점수 표는 관리자만 읽을 수 있어 읽기 전용 DB 함수로 가져온다.
import "server-only";
import { createServiceClient } from "@/lib/supabase/service";

export type ScoreFactor = { score: number | null; weight: number };

export type CategoryScore = {
  category_id: number;
  category: string;
  total: number | null;
  factors: Record<string, ScoreFactor>;
  coverage: number | null;
  notes: string[];
  excluded: string | null;
  // v3부터: 그룹 점수(비용·공간·입지·업종 적합)와 교통 나눔(지하철·버스). v1 점수에는 없음(null).
  groups?: Record<string, ScoreFactor> | null;
  transit?: { subway: number | null; bus: number | null; subway_share: number } | null;
};

export type ScoreDetail = {
  version: string | null;
  labels: Record<string, string>;
  // v3부터: 그룹 이름과 그룹마다 들어가는 항목 키. v1이면 null.
  group_labels?: Record<string, string> | null;
  group_factors?: Record<string, string[]> | null;
  items: CategoryScore[];
};

// 상세 내용을 볼 수 있는지는 listing_detail이 먼저 확인한다. 이 함수는 그 뒤에만 부른다.
export async function getScoreDetail(listingId: string): Promise<ScoreDetail | null> {
  const service = createServiceClient();
  if (!service) return null;
  const { data, error } = await service.rpc("listing_score_detail", { p_listing: listingId });
  if (error || !data) return null;
  return data as ScoreDetail;
}

export const NOTE_LABELS: Record<string, string> = {
  building_missing: "건물 용도 정보가 없어 그 항목은 빼고 계산했어요.",
  floor_unknown: "층 정보를 알 수 없어 그 항목은 빼고 계산했어요.",
  building_estimated: "건물 용도는 건축물대장 대신 같은 용도 건물들의 점수로 추정했어요.",
};

export const EXCLUDED_LABELS: Record<string, string> = {
  low_coverage: "점수를 낼 정보가 부족해 점수를 매기지 않았어요.",
  no_location: "위치 정보가 없어 점수를 매기지 않았어요.",
  unknown_category: "이 업종의 점수 기준이 없어요.",
};
