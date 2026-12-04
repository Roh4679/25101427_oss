import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { CATEGORIES, MAX_IMAGES, checkImage, errorMessage, imageUrl, removeImages, uploadImage } from '../lib/util'

export default function PostForm() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ category: 'free', title: '', content: '' })
  const [original, setOriginal] = useState([])
  const [kept, setKept] = useState([])
  const [files, setFiles] = useState([])
  const [ready, setReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setError(''); setFiles([])
    if (!id) {
      setForm({ category: 'free', title: '', content: '' }); setOriginal([]); setKept([]); setReady(true)
      return
    }
    setReady(false)
    supabase.from('posts').select('*').eq('id', id).maybeSingle().then(({ data, error }) => {
      if (error || !data || data.author_id !== user.id) return setError(error ? errorMessage(error) : '수정할 수 없는 게시글입니다.')
      setForm({ category: data.category, title: data.title, content: data.content })
      setOriginal(data.image_paths); setKept(data.image_paths); setReady(true)
    })
  }, [id, user.id])

  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files])
  useEffect(() => () => previews.forEach(URL.revokeObjectURL), [previews])

  const field = (name) => ({ value: form[name], onChange: (e) => setForm({ ...form, [name]: e.target.value }) })

  function pick(e) {
    const added = [...e.target.files]
    e.target.value = ''
    const problem = added.map(checkImage).find(Boolean)
    if (problem) return setError(problem)
    if (kept.length + files.length + added.length > MAX_IMAGES) return setError(`이미지는 최대 ${MAX_IMAGES}장까지 올릴 수 있습니다.`)
    setError(''); setFiles([...files, ...added])
  }

  async function submit(e) {
    e.preventDefault()
    const title = form.title.trim(), content = form.content.trim()
    if (!title || !content) return setError('제목과 내용을 입력해 주세요.')
    setBusy(true); setError('')
    const uploaded = []
    try {
      for (const f of files) uploaded.push(await uploadImage(user.id, f))
      const row = { category: form.category, title, content, image_paths: [...kept, ...uploaded] }
      const query = id ? supabase.from('posts').update(row).eq('id', id) : supabase.from('posts').insert(row)
      const { data, error } = await query.select('id').single()
      if (error) throw error
      await removeImages(original.filter((p) => !kept.includes(p)))
      navigate(`/posts/${data.id}`, { replace: true })
    } catch (err) {
      await removeImages(uploaded)
      setError(errorMessage(err)); setBusy(false)
    }
  }

  if (!ready) return error ? <p className="error">{error}</p> : <p className="muted">불러오는 중…</p>

  const Preview = ({ src, onRemove }) => (
    <figure><img src={src} alt="" /><button type="button" aria-label="이미지 제거" disabled={busy} onClick={onRemove}>×</button></figure>
  )

  return (
    <form className="card" onSubmit={submit}>
      <h1>{id ? '글 수정' : '글쓰기'}</h1>
      <label>게시판<select {...field('category')}>{Object.entries(CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>제목<input {...field('title')} required maxLength={100} /></label>
      <label>내용<textarea {...field('content')} required maxLength={10000} rows={12} /></label>
      <label>이미지 (최대 {MAX_IMAGES}장, 장당 5MB)<input type="file" accept="image/jpeg,image/png,image/gif,image/webp" multiple disabled={busy} onChange={pick} /></label>
      <div className="previews">
        {kept.map((p) => <Preview key={p} src={imageUrl(p)} onRemove={() => setKept(kept.filter((x) => x !== p))} />)}
        {previews.map((src, i) => <Preview key={src} src={src} onRemove={() => setFiles(files.filter((_, j) => j !== i))} />)}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row"><button className="btn" disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
        <button type="button" className="btn ghost" onClick={() => navigate(-1)}>취소</button></div>
    </form>
  )
}
