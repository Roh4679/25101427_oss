import { supabase } from "../../../../lib/supabase";

// 문제 8: 로그인은 확인하지만, 주소의 주문 번호만 바꾸면 다른 사람 주문을 볼 수 있다
export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Response(null, { status: 401 });
  const { data } = await supabase.from("orders").select("*").eq("id", params.id).single();
  return Response.json(data);
}
