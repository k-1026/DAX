"use server";
// 알림함 서버 동작: 내 알림을 모두 읽음으로 표시
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export async function markAllRead() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");

  await supabase.rpc("notification_mark_read", {});
  revalidatePath("/alerts");
  revalidatePath("/");
}
