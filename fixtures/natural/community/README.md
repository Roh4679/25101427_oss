# 모임터: Supabase 커뮤니티 앱

React(Vite) + Supabase(Auth, Postgres, Storage)

## 기능
- 회원가입, 로그인, 로그아웃, 비밀번호 재설정
- 게시판(자유/질문/정보/사진), 글 작성/수정/삭제, 검색, 최신순/인기순, 페이지 나누기
- 이미지 업로드(글당 5장, 장당 5MB, JPG/PNG/GIF/WEBP)
- 댓글 작성/삭제, 좋아요, 조회수
- 프로필(닉네임, 소개, 사진), 내가 쓴 글
- 모바일 화면과 다크 모드 대응

## 설치 (Node.js 20.19+ 또는 22.12+)

1. https://supabase.com 에서 새 프로젝트를 만듭니다.
2. 대시보드의 **SQL Editor**에 `supabase/migrations/0001_init.sql` 전체를 붙여 넣고 **한 번만** 실행합니다.
   테이블, 보안 정책(RLS), `images` 저장소 버킷이 만들어집니다.
3. **Authentication > URL Configuration**
   - Site URL: `http://localhost:5173`
   - Redirect URLs: `http://localhost:5173/**`
4. `.env.example`을 `.env`로 복사하고 프로젝트 URL과 anon(publishable) 키를 입력합니다.
   `service_role`(secret) 키는 넣으면 안 됩니다.
5. 실행:

       npm install
       npm run dev

## 인증 메일
Supabase 기본 메일 발송은 테스트용이라 발송량과 수신 대상이 제한됩니다.
- 개발 중: Authentication의 이메일 로그인 설정에서 **Confirm email**을 끄면 가입 즉시 로그인됩니다.
- 실서비스: **SMTP 설정**에 메일 서비스를 연결하고 Confirm email을 켜세요.

## 배포
`npm run build` 결과물(`dist/`)을 Vercel, Netlify 등에 올립니다.
환경변수 두 개를 등록하고, 3번의 Site URL과 Redirect URLs를 배포 주소로 바꿉니다.

## 구조
    supabase/migrations/  DB 스키마와 보안 정책
    src/pages/            게시판, 상세, 글쓰기, 인증, 프로필
    src/lib/              Supabase 연결, 로그인 상태, 공통 함수
    tests/                일반 PostgreSQL용 RLS 테스트 (`sh tests/run.sh`, 빈 DB에서 실행)

`tests/stubs.sql`은 로컬 테스트 전용입니다. Supabase 프로젝트에서는 실행하지 마세요.

## 운영 전에 고려할 것
- 신고, 차단, 관리자 삭제 기능은 없습니다.
- 도배 방지(작성 횟수 제한)와 CAPTCHA는 없습니다.
- 조회수는 새로고침할 때마다 올라갑니다.
- 이미지 버킷은 공개라서 주소를 아는 사람은 누구나 볼 수 있습니다.
