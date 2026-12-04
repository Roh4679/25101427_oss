import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { errorMessage } from '../lib/util'

function useSubmit(fn) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const onSubmit = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try { await fn(Object.fromEntries(new FormData(e.currentTarget))) }
    catch (err) { setError(errorMessage(err)) }
    finally { setBusy(false) }
  }
  return { busy, error, onSubmit }
}

const Email = () => <label>이메일<input name="email" type="email" required autoComplete="email" /></label>
const Password = ({ isNew }) => (
  <label>비밀번호<input name="password" type="password" required minLength={isNew ? 8 : undefined}
    autoComplete={isNew ? 'new-password' : 'current-password'} placeholder={isNew ? '8자 이상' : ''} /></label>
)

function Form({ title, submit, label, children, footer }) {
  return (
    <form className="card narrow" onSubmit={submit.onSubmit}>
      <h1>{title}</h1>
      {children}
      {submit.error && <p className="error" role="alert">{submit.error}</p>}
      <button className="btn" disabled={submit.busy}>{submit.busy ? '처리 중…' : label}</button>
      {footer}
    </form>
  )
}

export function Login() {
  const { session } = useAuth()
  const from = useLocation().state?.from || '/'
  const submit = useSubmit(async ({ email, password }) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw error
  })
  if (session) return <Navigate to={from} replace />
  return (
    <Form title="로그인" label="로그인" submit={submit}
      footer={<p className="muted"><Link to="/signup">회원가입</Link> · <Link to="/forgot">비밀번호 찾기</Link></p>}>
      <Email /><Password />
    </Form>
  )
}

export function Signup() {
  const { session } = useAuth()
  const [sent, setSent] = useState(false)
  const submit = useSubmit(async ({ email, password, password2, nickname }) => {
    const nick = nickname.trim()
    if (nick.length < 2) throw new Error('닉네임은 2자 이상이어야 합니다.')
    if (password !== password2) throw new Error('비밀번호가 서로 다릅니다.')
    const { data: taken, error: lookupError } = await supabase.from('profiles').select('id').eq('nickname', nick).maybeSingle()
    if (lookupError) throw lookupError
    if (taken) throw new Error('이미 사용 중인 닉네임입니다.')
    const { data, error } = await supabase.auth.signUp({
      email, password, options: { data: { nickname: nick }, emailRedirectTo: window.location.origin },
    })
    if (error) throw error
    if (!data.session) setSent(true)
  })
  if (session) return <Navigate to="/" replace />
  if (sent) return <div className="card narrow"><h1>메일함을 확인해 주세요</h1><p>인증 링크를 누르면 가입이 완료됩니다. 메일이 오지 않으면 이미 가입된 이메일인지 확인해 주세요.</p></div>
  return (
    <Form title="회원가입" label="가입하기" submit={submit}
      footer={<p className="muted">이미 계정이 있나요? <Link to="/login">로그인</Link></p>}>
      <Email />
      <label>닉네임<input name="nickname" required minLength={2} maxLength={20} /></label>
      <Password isNew />
      <label>비밀번호 확인<input name="password2" type="password" required autoComplete="new-password" /></label>
    </Form>
  )
}

export function Forgot() {
  const [sent, setSent] = useState(false)
  const submit = useSubmit(async ({ email }) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` })
    if (error) throw error
    setSent(true)
  })
  return (
    <Form title="비밀번호 찾기" label="재설정 메일 보내기" submit={submit}>
      <Email />
      {sent && <p role="status">가입된 이메일이라면 재설정 링크가 전송됩니다.</p>}
    </Form>
  )
}

export function ResetPassword() {
  const { session, setRecovering } = useAuth()
  const navigate = useNavigate()
  const submit = useSubmit(async ({ password }) => {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) throw error
    setRecovering(false)
    navigate('/')
  })
  if (session === null) return <p>링크가 만료되었습니다. <Link to="/forgot">다시 요청하기</Link></p>
  return <Form title="새 비밀번호 설정" label="변경하기" submit={submit}><Password isNew /></Form>
}
