import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import Avatar from '../components/Avatar'
import { CATEGORIES, errorMessage, formatDate, imageUrl, removeImages } from '../lib/util'

export default function PostDetail() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [post, setPost] = useState(undefined)
  const [comments, setComments] = useState([])
  const [liked, setLiked] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const viewed = useRef(null)

  const load = useCallback(async () => {
    const [p, c, l] = await Promise.all([
      supabase.from('post_list').select('*').eq('id', id).maybeSingle(),
      supabase.from('comments').select('*, profiles(nickname, avatar_path)').eq('post_id', id).order('created_at'),
      user ? supabase.from('likes').select('post_id').eq('post_id', id).eq('user_id', user.id).maybeSingle() : { data: null },
    ])
    const failed = p.error || c.error || l.error
    if (failed) setError(errorMessage(failed))
    setPost(p.data)
    setComments(c.data ?? [])
    setLiked(Boolean(l.data))
  }, [id, user?.id])

  useEffect(() => {
    const first = viewed.current !== id
    viewed.current = id
    ;(async () => {
      if (first) await supabase.rpc('increment_view', { p_post_id: Number(id) })
      await load()
    })()
  }, [load])

  async function run(action) {
    setBusy(true); setError('')
    try {
      const { error } = await action()
      if (error) throw error
      await load()
      return true
    } catch (e) { setError(errorMessage(e)); return false }
    finally { setBusy(false) }
  }

  const toggleLike = () => {
    if (!user) return navigate('/login', { state: { from: `/posts/${id}` } })
    run(() => liked
      ? supabase.from('likes').delete().eq('post_id', id).eq('user_id', user.id)
      : supabase.from('likes').insert({ post_id: Number(id) }))
  }

  async function addComment(e) {
    e.preventDefault()
    const form = e.currentTarget
    const content = form.content.value.trim()
    if (content && await run(() => supabase.from('comments').insert({ post_id: Number(id), content }))) form.reset()
  }

  async function removePost() {
    if (!window.confirm('게시글을 삭제할까요?')) return
    setBusy(true)
    const { error } = await supabase.from('posts').delete().eq('id', id)
    if (error) { setError(errorMessage(error)); return setBusy(false) }
    await removeImages(post.image_paths)
    navigate('/')
  }

  if (post === undefined) return <p className="muted">불러오는 중…</p>
  if (!post) return <p>{error || '삭제되었거나 없는 게시글입니다.'} <Link to="/">목록으로</Link></p>

  return (
    <>
      <article className="card">
        <span className="badge">{CATEGORIES[post.category]}</span>
        <h1>{post.title}</h1>
        <div className="row author"><Avatar path={post.avatar_path} name={post.nickname} />
          <span className="muted">{post.nickname} · {formatDate(post.created_at)} · 조회 {post.view_count}</span></div>
        <div className="body">{post.content}</div>
        {post.image_paths.map((path) => <img key={path} className="photo" src={imageUrl(path)} alt="첨부 이미지" />)}
        <div className="row between">
          <button className={liked ? 'btn' : 'btn ghost'} aria-pressed={liked} disabled={busy} onClick={toggleLike}>♥ 좋아요 {post.like_count}</button>
          {user?.id === post.author_id && (
            <div className="row"><Link to={`/posts/${id}/edit`}>수정</Link><button className="link danger" disabled={busy} onClick={removePost}>삭제</button></div>
          )}
        </div>
      </article>
      {error && <p className="error" role="alert">{error}</p>}
      <section className="card">
        <h2>댓글 {comments.length}</h2>
        {comments.map((c) => (
          <div key={c.id} className="comment">
            <div className="row between">
              <div className="row"><Avatar path={c.profiles?.avatar_path} name={c.profiles?.nickname} size={24} />
                <strong>{c.profiles?.nickname}</strong><span className="muted">{formatDate(c.created_at)}</span></div>
              {user?.id === c.author_id && <button className="link danger" disabled={busy}
                onClick={() => window.confirm('댓글을 삭제할까요?') && run(() => supabase.from('comments').delete().eq('id', c.id))}>삭제</button>}
            </div>
            <div className="body">{c.content}</div>
          </div>
        ))}
        {user ? (
          <form className="row" onSubmit={addComment}>
            <input name="content" required maxLength={1000} placeholder="댓글을 입력하세요" aria-label="댓글" />
            <button className="btn" disabled={busy}>등록</button>
          </form>
        ) : <p className="muted"><Link to="/login" state={{ from: `/posts/${id}` }}>로그인</Link> 후 댓글을 쓸 수 있습니다.</p>}
      </section>
    </>
  )
}
