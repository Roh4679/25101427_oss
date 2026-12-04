import { supabase } from './supabase'

export const CATEGORIES = { free: '자유', question: '질문', info: '정보', photo: '사진' }
export const MAX_IMAGES = 5
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp' }

export const imageUrl = (path) => supabase.storage.from('images').getPublicUrl(path).data.publicUrl

export function checkImage(file) {
  if (!EXT[file.type]) return 'JPG, PNG, GIF, WEBP 이미지만 올릴 수 있습니다.'
  if (file.size > 5 * 1024 * 1024) return '이미지는 장당 5MB 이하여야 합니다.'
  return null
}

export async function uploadImage(userId, file) {
  const problem = checkImage(file)
  if (problem) throw new Error(problem)
  const path = `${userId}/${crypto.randomUUID()}.${EXT[file.type]}`
  const { error } = await supabase.storage.from('images').upload(path, file, { contentType: file.type })
  if (error) throw error
  return path
}

// 저장소 정리는 실패해도 본 작업을 되돌리지 않는다
export async function removeImages(paths) {
  if (!paths.length) return
  const { error } = await supabase.storage.from('images').remove(paths)
  if (error) console.warn('이미지 삭제 실패', error)
}

export function formatDate(iso) {
  const diff = (Date.now() - new Date(iso)) / 1000
  if (diff < 60) return '방금 전'
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`
  return new Date(iso).toLocaleDateString('ko-KR')
}

export function errorMessage(e) {
  const m = e?.message || String(e)
  if (m.includes('Invalid login credentials')) return '이메일 또는 비밀번호가 올바르지 않습니다.'
  if (m.includes('Email not confirmed')) return '이메일 인증을 먼저 완료해 주세요.'
  if (m.includes('already registered')) return '이미 가입된 이메일입니다.'
  if (m.includes('profiles_nickname_key')) return '이미 사용 중인 닉네임입니다.'
  if (m.includes('Failed to fetch')) return '서버에 연결할 수 없습니다. 네트워크와 설정을 확인해 주세요.'
  return m
}
