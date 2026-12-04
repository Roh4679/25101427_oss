-- 커뮤니티 앱 스키마: 프로필, 게시글, 댓글, 좋아요, 이미지 저장소, RLS 정책

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname text not null unique check (char_length(nickname) between 2 and 20),
  bio text not null default '' check (char_length(bio) <= 200),
  avatar_path text,
  created_at timestamptz not null default now(),
  check (avatar_path is null or split_part(avatar_path, '/', 1) = id::text)
);

create table public.posts (
  id bigint generated always as identity primary key,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  category text not null check (category in ('free', 'question', 'info', 'photo')),
  title text not null check (char_length(btrim(title)) between 1 and 100),
  content text not null check (char_length(btrim(content)) between 1 and 10000),
  image_paths text[] not null default '{}' check (cardinality(image_paths) <= 5),
  view_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index posts_created_idx on public.posts (created_at desc);
create index posts_category_idx on public.posts (category, created_at desc);
create index posts_author_idx on public.posts (author_id);

create table public.comments (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.posts (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index comments_post_idx on public.comments (post_id, created_at);

create table public.likes (
  post_id bigint not null references public.posts (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

-- 가입 시 프로필 자동 생성. 닉네임이 겹치거나 규칙에 안 맞으면 임시 닉네임을 부여한다.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  nick text := btrim(coalesce(new.raw_user_meta_data ->> 'nickname', ''));
begin
  if char_length(nick) not between 2 and 20
     or exists (select 1 from public.profiles where nickname = nick) then
    nick := 'user_' || substr(replace(new.id::text, '-', ''), 1, 12);
  end if;
  insert into public.profiles (id, nickname) values (new.id, nick);
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger posts_touch before update of title, content, category, image_paths on public.posts
  for each row execute function public.touch_updated_at();

-- 조회수 증가 (사용자는 view_count 컬럼을 직접 수정할 수 없다)
create function public.increment_view(p_post_id bigint) returns void
language sql security definer set search_path = '' as $$
  update public.posts set view_count = view_count + 1 where id = p_post_id;
$$;

-- 목록 조회용 뷰: 호출한 사용자의 RLS가 적용된다
create view public.post_list with (security_invoker = true) as
select p.*, pr.nickname, pr.avatar_path,
  (select count(*) from public.likes l where l.post_id = p.id)::int as like_count,
  (select count(*) from public.comments c where c.post_id = p.id)::int as comment_count
from public.posts p
join public.profiles pr on pr.id = p.author_id;

-- 권한: 필요한 컬럼만 허용
revoke all on public.profiles, public.posts, public.comments, public.likes, public.post_list from anon, authenticated;
grant select on public.profiles, public.posts, public.comments, public.likes, public.post_list to anon, authenticated;
grant update (nickname, bio, avatar_path) on public.profiles to authenticated;
grant insert (category, title, content, image_paths) on public.posts to authenticated;
grant update (category, title, content, image_paths) on public.posts to authenticated;
grant delete on public.posts to authenticated;
grant insert (post_id, content) on public.comments to authenticated;
grant delete on public.comments to authenticated;
grant insert (post_id) on public.likes to authenticated;
grant delete on public.likes to authenticated;
revoke execute on function public.increment_view(bigint) from public;
grant execute on function public.increment_view(bigint) to anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.likes enable row level security;

create policy "profiles read" on public.profiles for select using (true);
create policy "profiles update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- 게시글 이미지 경로는 본인 폴더만 참조할 수 있다
create function public.own_paths(paths text[]) returns boolean
language sql stable set search_path = '' as $$
  select coalesce(bool_and(split_part(p, '/', 1) = (select auth.uid())::text), true) from unnest(paths) p;
$$;

create policy "posts read" on public.posts for select using (true);
create policy "posts insert own" on public.posts for insert to authenticated
  with check (author_id = (select auth.uid()) and public.own_paths(image_paths));
create policy "posts update own" on public.posts for update to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()) and public.own_paths(image_paths));
create policy "posts delete own" on public.posts for delete to authenticated
  using (author_id = (select auth.uid()));

create policy "comments read" on public.comments for select using (true);
create policy "comments insert own" on public.comments for insert to authenticated
  with check (author_id = (select auth.uid()));
create policy "comments delete own" on public.comments for delete to authenticated
  using (author_id = (select auth.uid()));

create policy "likes read" on public.likes for select using (true);
create policy "likes insert own" on public.likes for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "likes delete own" on public.likes for delete to authenticated
  using (user_id = (select auth.uid()));

-- 이미지 저장소: 공개 읽기, 본인 폴더({user_id}/...)에만 업로드/삭제
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('images', 'images', true, 5242880, array['image/jpeg', 'image/png', 'image/gif', 'image/webp']);

create policy "images insert own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "images select own folder" on storage.objects for select to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "images delete own folder" on storage.objects for delete to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
