create table public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id),
  item text,
  created_at timestamptz default now()
);

alter table public.orders enable row level security;

-- 문제 1: 로그인만 하면 누구의 주문이든 수정할 수 있다 (소유자 조건 없음)
create policy "로그인 사용자 수정" on public.orders
  for update to authenticated using (true);

-- 문제 2: 로그인만 하면 모든 주문을 볼 수 있다
create policy "로그인 사용자 조회" on public.orders
  for select using (auth.uid() is not null);

-- 통과: 본인 주문만 추가
create policy "본인 주문 추가" on public.orders
  for insert with check (auth.uid() = user_id);

-- 문제 3: 영수증 버킷을 공개로 만든다
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', true);

-- 문제 4: RLS를 건너뛰는 함수인데 호출한 사람을 확인하지 않는다
create or replace function public.delete_order(order_id uuid) returns void
language sql security definer as $$
  delete from public.orders where id = order_id;
$$;

-- 통과: 가입 트리거 함수는 RPC로 부를 수 없다
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  return new;
end;
$$;
