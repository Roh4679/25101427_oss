\set ON_ERROR_STOP on
create function public.expect_fail(q text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then raise notice 'OK 차단: % (%)', q, sqlerrm; return; end;
  raise exception '차단되어야 하는데 성공함: %', q;
end $$;
create function public.expect_rows(q text, n int) returns void language plpgsql as $$
declare c int;
begin execute q; get diagnostics c = row_count;
  if c <> n then raise exception '행 수 불일치 %/%: %', c, n, q; end if;
  raise notice 'OK % 행: %', n, q;
end $$;

insert into auth.users values ('11111111-1111-1111-1111-111111111111', '{"nickname":"철수"}'),
                              ('22222222-2222-2222-2222-222222222222', '{"nickname":"철수"}');
select expect_rows($q$select 1 from profiles where nickname='철수'$q$, 1);
select expect_rows($q$select 1 from profiles where nickname like 'user\_%'$q$, 1);

set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select expect_rows($q$insert into posts(category,title,content,image_paths) values('free','안녕','본문','{11111111-1111-1111-1111-111111111111/a.png}')$q$, 1);
select expect_fail($q$insert into posts(category,title,content,image_paths) values('free','x','y','{22222222-2222-2222-2222-222222222222/a.png}')$q$);
select expect_fail($q$insert into posts(author_id,category,title,content) values('22222222-2222-2222-2222-222222222222','free','x','y')$q$);
select expect_fail($q$insert into posts(category,title,content) values('free','  ','y')$q$);
select expect_fail($q$update posts set view_count=999$q$);
select expect_rows($q$insert into comments(post_id,content) values(1,'댓글')$q$, 1);
select expect_rows($q$insert into likes(post_id) values(1)$q$, 1);
select expect_fail($q$insert into likes(post_id) values(1)$q$);
select expect_rows($q$insert into storage.objects(bucket_id,name) values('images','11111111-1111-1111-1111-111111111111/a.png')$q$, 1);
select expect_fail($q$insert into storage.objects(bucket_id,name) values('images','22222222-2222-2222-2222-222222222222/a.png')$q$);

set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select expect_rows($q$update posts set title='해킹'$q$, 0);
select expect_rows($q$delete from posts$q$, 0);
select expect_rows($q$delete from comments$q$, 0);
select expect_rows($q$delete from likes$q$, 0);
select expect_rows($q$delete from storage.objects$q$, 0);
select expect_rows($q$update profiles set bio='x' where nickname='철수'$q$, 0);
select expect_fail($q$update profiles set nickname='철수' where id=auth.uid()$q$);
select expect_fail($q$update profiles set avatar_path='11111111-1111-1111-1111-111111111111/a.png' where id=auth.uid()$q$);

set role anon;
set request.jwt.claim.sub = '';
select expect_rows($q$select * from post_list where like_count=1 and comment_count=1$q$, 1);
select expect_fail($q$insert into posts(category,title,content) values('free','x','y')$q$);
select expect_fail($q$delete from comments$q$);
select increment_view(1);
select expect_rows($q$select 1 from posts where view_count=1 and updated_at=created_at$q$, 1);

set role authenticated;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select expect_rows($q$update posts set title='수정' where id=1$q$, 1);
select expect_rows($q$delete from posts where id=1$q$, 1);
select expect_rows($q$select 1 from comments$q$, 0);
select '모든 RLS 테스트 통과' as result;
