import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import Avatar from '../components/Avatar'
import { errorMessage, formatDate, removeImages, uploadImage } from '../lib/util'

export default function Profile() {
  const { user, profile, reloadProfile } = useAuth()
  const [posts, setPosts] = useState([])
  const [message, setMessage] = useState({})
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase.from('post_list').select('id, title, created_at').eq('author_id', user.id)
      .order('created_at', { ascending: false }).limit(50)
      .then(({ data, error }) => { if (error) setMessage({ error: errorMessage(error) }); setPosts(data ?? []) })
  }, [user.id])

  if (!profile) return <p className="muted">불러오는 중…</p>

  async function save(e) {
    e.preventDefault()
    const f = e.currentTarget
    const nickname = f.nickname.value.trim()
    if (nickname.length < 2) return setMessage({ error: '닉네임은 2자 이상이어야 합니다.' })
    setBusy(true); setMessage({})
    let uploaded
    try {
      const file = f.avatar.files[0]
      if (file) uploaded = await uploadImage(user.id, file)
      const { error } = await supabase.from('profiles')
        .update({ nickname, bio: f.bio.value.trim(), ...(uploaded && { avatar_path: uploaded }) }).eq('id', user.id)
      if (error) throw error
      if (uploaded && profile.avatar_path) await removeImages([profile.avatar_path])
      f.avatar.value = ''
      await reloadProfile()
      setMessage({ ok: '저장했습니다.' })
    } catch (err) {
      if (uploaded) await removeImages([uploaded])
      setMessage({ error: errorMessage(err) })
    } finally { setBusy(false) }
  }

  return (
    <>
      <form className="card" onSubmit={save}>
        <h1>내 프로필</h1>
        <div className="row"><Avatar path={profile.avatar_path} name={profile.nickname} size={64} /><span className="muted">{user.email}</span></div>
        <label>프로필 사진<input name="avatar" type="file" accept="image/jpeg,image/png,image/gif,image/webp" /></label>
        <label>닉네임<input name="nickname" defaultValue={profile.nickname} required minLength={2} maxLength={20} /></label>
        <label>소개<textarea name="bio" defaultValue={profile.bio} maxLength={200} rows={3} /></label>
        {message.error && <p className="error" role="alert">{message.error}</p>}
        {message.ok && <p role="status">{message.ok}</p>}
        <button className="btn" disabled={busy}>저장</button>
      </form>
      <section className="card">
        <h2>내가 쓴 글</h2>
        {posts.length === 0 && <p className="muted">아직 작성한 글이 없습니다.</p>}
        {posts.map((p) => <p key={p.id} className="row between"><Link to={`/posts/${p.id}`}>{p.title}</Link><span className="muted">{formatDate(p.created_at)}</span></p>)}
      </section>
    </>
  )
}
