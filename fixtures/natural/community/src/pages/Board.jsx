import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { CATEGORIES, errorMessage, formatDate, imageUrl } from '../lib/util'

const PAGE = 10

export default function Board() {
  const [params, setParams] = useSearchParams()
  const category = params.get('category') || ''
  const q = params.get('q') || ''
  const sort = params.get('sort') === 'popular' ? 'popular' : 'new'
  const page = Math.max(1, parseInt(params.get('page'), 10) || 1)
  const [state, setState] = useState({ loading: true, posts: [], total: 0, error: '' })

  useEffect(() => {
    let stale = false
    setState((s) => ({ ...s, loading: true, error: '' }))
    let query = supabase.from('post_list').select('*', { count: 'exact' })
    if (category) query = query.eq('category', category)
    // PostgREST 필터 문법에 쓰이는 문자와 와일드카드는 제거한다
    const term = q.replace(/[,()"\\%_*]/g, ' ').trim()
    if (term) query = query.or(`title.ilike.%${term}%,content.ilike.%${term}%`)
    if (sort === 'popular') query = query.order('like_count', { ascending: false })
    query = query.order('created_at', { ascending: false }).range((page - 1) * PAGE, page * PAGE - 1)
    query.then(({ data, count, error }) => {
      if (!stale) setState({ loading: false, posts: data ?? [], total: count ?? 0, error: error ? errorMessage(error) : '' })
    })
    return () => { stale = true }
  }, [category, q, sort, page])

  const set = (changes) => {
    const next = new URLSearchParams(params)
    next.delete('page')
    for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k)
    setParams(next)
  }
  const pages = Math.max(1, Math.ceil(state.total / PAGE))

  return (
    <>
      <div className="row between">
        <div className="tabs">
          {[['', '전체'], ...Object.entries(CATEGORIES)].map(([key, name]) => (
            <button key={key} className={category === key ? 'tab on' : 'tab'} onClick={() => set({ category: key })}>{name}</button>
          ))}
        </div>
        <Link to="/write" className="btn">글쓰기</Link>
      </div>
      <form className="row search" key={q} onSubmit={(e) => { e.preventDefault(); set({ q: e.currentTarget.q.value.trim() }) }}>
        <input name="q" defaultValue={q} placeholder="제목, 내용 검색" aria-label="검색어" />
        <select value={sort} aria-label="정렬" onChange={(e) => set({ sort: e.target.value === 'popular' ? 'popular' : '' })}>
          <option value="new">최신순</option><option value="popular">인기순</option>
        </select>
        <button className="btn ghost">검색</button>
      </form>
      {state.error && <p className="error" role="alert">{state.error}</p>}
      {state.loading ? <p className="muted">불러오는 중…</p> : !state.error && state.posts.length === 0 ? (
        <p className="card muted">게시글이 없습니다.</p>
      ) : (
        <ul className="list">
          {state.posts.map((p) => (
            <li key={p.id}>
              <Link to={`/posts/${p.id}`} className="card item">
                <div className="grow">
                  <span className="badge">{CATEGORIES[p.category]}</span>
                  <h2>{p.title}</h2>
                  <p className="muted">{p.nickname} · {formatDate(p.created_at)} · 조회 {p.view_count} · 좋아요 {p.like_count} · 댓글 {p.comment_count}</p>
                </div>
                {p.image_paths[0] && <img className="thumb" src={imageUrl(p.image_paths[0])} alt="" loading="lazy" />}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="row center">
          <button className="btn ghost" disabled={page <= 1} onClick={() => set({ page: String(page - 1) })}>이전</button>
          <span>{page} / {pages}</span>
          <button className="btn ghost" disabled={page >= pages} onClick={() => set({ page: String(page + 1) })}>다음</button>
        </div>
      )}
    </>
  )
}
