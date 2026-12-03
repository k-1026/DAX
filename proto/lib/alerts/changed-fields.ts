// 알림의 "바뀐 항목" 이름 목록.
// DB(listing_versions.changed_fields)는 {"rent": {before, after}} 같은 객체로 저장하므로 키를 쓴다.
// 예전 모양인 문자열 배열도 받아 주고, 그 밖의 모양이면 빈 목록을 돌려준다(화면이 깨지지 않게).
export function changedFieldNames(fields: unknown): string[] {
  if (Array.isArray(fields)) return fields.filter((f): f is string => typeof f === "string");
  if (fields && typeof fields === "object") return Object.keys(fields);
  return [];
}
