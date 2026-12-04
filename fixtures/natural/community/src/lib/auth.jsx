import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { supabase } from './supabase'

const Ctx = createContext(null)
export const useAuth = () => useContext(Ctx)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined)
  const [profile, setProfile] = useState(null)
  const [recovering, setRecovering] = useState(false)
  const userId = session?.user.id

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  const reloadProfile = useCallback(async () => {
    if (!userId) return setProfile(null)
    const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle()
    setProfile(data)
  }, [userId])

  useEffect(() => { reloadProfile() }, [reloadProfile])

  return (
    <Ctx.Provider value={{ session, user: session?.user ?? null, profile, reloadProfile, recovering, setRecovering }}>
      {children}
    </Ctx.Provider>
  )
}

export function RequireAuth({ children }) {
  const { session } = useAuth()
  const location = useLocation()
  if (session === undefined) return <p className="muted">불러오는 중…</p>
  if (!session) return <Navigate to="/login" state={{ from: location.pathname }} replace />
  return children
}
