import { useEffect } from 'react'
import { Link, Route, Routes, useNavigate } from 'react-router-dom'
import { useAuth, RequireAuth } from './lib/auth'
import { supabase } from './lib/supabase'
import Avatar from './components/Avatar'
import Board from './pages/Board'
import PostDetail from './pages/PostDetail'
import PostForm from './pages/PostForm'
import { Login, Signup, Forgot, ResetPassword } from './pages/AuthPages'
import Profile from './pages/Profile'

export default function App() {
  const { session, user, profile, recovering } = useAuth()
  const navigate = useNavigate()

  useEffect(() => { if (recovering) navigate('/reset-password') }, [recovering])

  return (
    <>
      <header>
        <div className="bar">
          <Link to="/" className="logo">모임터</Link>
          <nav>
            {session === undefined ? null : user ? (
              <>
                <Link to="/me" className="me"><Avatar path={profile?.avatar_path} name={profile?.nickname} />{profile?.nickname}</Link>
                <button className="link" onClick={async () => { await supabase.auth.signOut(); navigate('/') }}>로그아웃</button>
              </>
            ) : (
              <><Link to="/login">로그인</Link><Link to="/signup" className="btn">회원가입</Link></>
            )}
          </nav>
        </div>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Board />} />
          <Route path="/posts/:id" element={<PostDetail />} />
          <Route path="/write" element={<RequireAuth><PostForm /></RequireAuth>} />
          <Route path="/posts/:id/edit" element={<RequireAuth><PostForm /></RequireAuth>} />
          <Route path="/me" element={<RequireAuth><Profile /></RequireAuth>} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot" element={<Forgot />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="*" element={<p>페이지를 찾을 수 없습니다. <Link to="/">홈으로</Link></p>} />
        </Routes>
      </main>
    </>
  )
}
