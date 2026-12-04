import { createClient } from "@supabase/supabase-js";

// 문제 7: 관리자 API인데 로그인 여부만 보고 관리자인지는 확인하지 않는다
export async function DELETE(request: Request) {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const { data } = await admin.auth.getUser(request.headers.get("x-access-token") ?? "");
  if (!data.user) return new Response(null, { status: 401 });
  const { userId } = await request.json();
  await admin.auth.admin.deleteUser(userId);
  return new Response(null, { status: 204 });
}
