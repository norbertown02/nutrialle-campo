import { useState, useEffect, useCallback, useRef, createContext, useContext } from 'react'
import { supabase } from './supabase'
import {prepareOfflineAccount,offlineOwner} from './offlineAccount'

const AuthContext = createContext(null)

function formatarNomeFallback(emailOuNome) {
  if (!emailOuNome) return 'Vendedor'

  return String(emailOuNome)
    .split('@')[0]
    .replace(/[._-]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map(parte => parte.charAt(0).toUpperCase() + parte.slice(1).toLowerCase())
    .join(' ')
}

function escolherNomeProfile(profile, authUser) {
  return (
    profile?.name ||
    profile?.full_name ||
    profile?.display_name ||
    profile?.nome ||
    authUser?.user_metadata?.name ||
    authUser?.user_metadata?.full_name ||
    formatarNomeFallback(authUser?.email)
  )
}

function comTimeout(promise, ms, fallback) {
  return Promise.race([
    promise,
    new Promise(resolve => {
      setTimeout(() => resolve(fallback), ms)
    }),
  ])
}

// Cache em memória do último profile buscado com sucesso, por user id.
// onAuthStateChange do Supabase dispara sozinho de tempos em tempos
// (ex: renovação automática de token), e cada disparo refaz essa busca
// com um timeout curto. Em campo, com sinal ruim, é comum a busca
// demorar mais que o timeout — sem esse cache, isso fazia o nome
// correto (vindo de profiles.name) ser substituído silenciosamente pelo
// nome "chutado" a partir do e-mail de login, mesmo a tela já tendo
// mostrado o nome certo segundos antes.
const ultimoProfileConhecido = new Map()
const PROFILE_KEY = 'nc_verified_profile_v1'
const PROFILE_MAX_AGE = 7 * 86400000
function readProfile(id) {
  try { const p = JSON.parse(localStorage.getItem(PROFILE_KEY)||'null'); return p?.id===id && Date.now()-p.checkedAt < PROFILE_MAX_AGE ? p.profile : null } catch { return null }
}
function saveProfile(id,profile,email) { try { localStorage.setItem(PROFILE_KEY,JSON.stringify({id,profile,email,checkedAt:Date.now()})) } catch {} }
function offlineUser(){try{const p=JSON.parse(localStorage.getItem(PROFILE_KEY)||'null');if(!p?.id||offlineOwner()!==p.id||!p.profile||Date.now()-p.checkedAt>=PROFILE_MAX_AGE)return null;return {id:p.id,email:p.email,name:escolherNomeProfile(p.profile,{email:p.email}),role:p.profile.role||p.profile.cargo||'vendedor',profile:p.profile,offline:true}}catch{return null}}
function clearProfile() { try { localStorage.removeItem(PROFILE_KEY) } catch {} }

async function montarUsuario(authUser) {
  if (!authUser) return null
  await prepareOfflineAccount(authUser.id)

  let profile = readProfile(authUser.id)

  try {
    if (!navigator.onLine) return profile ? {id:authUser.id,email:authUser.email,name:escolherNomeProfile(profile,authUser),role:profile.role||profile.cargo||'vendedor',profile} : null
    const { data, error } = await comTimeout(
      supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .maybeSingle(),
      5000,
      { timeout: true }
    )

    if (!error && data) {
      profile = data
      ultimoProfileConhecido.set(authUser.id, data)
      saveProfile(authUser.id,data,authUser.email)
    }
  } catch (e) {
    console.warn('Erro ao carregar profile do usuário:', e)
  }

  // Busca deu timeout/falhou/não achou nada: em vez de cair direto pro
  // nome chutado do e-mail, usa o último profile que já carregamos com
  // sucesso pra esse usuário nesta sessão, se tiver.
  if (!profile && ultimoProfileConhecido.has(authUser.id)) {
    profile = ultimoProfileConhecido.get(authUser.id)
  }

  return {
    id: authUser.id,
    email: authUser.email,
    name: escolherNomeProfile(profile, authUser),
    role:
      profile?.role ||
      profile?.cargo ||
      'vendedor',
    profile,
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showSplash, setShowSplash] = useState(false)
  const usuarioRef = useRef(null)

  useEffect(() => {
    let ativo = true

    async function carregarSessao() {
      setLoading(true)
      if(!navigator.onLine){const local=offlineUser();usuarioRef.current=local;setUser(local);setLoading(false);return}

      try {
        const resultado = await comTimeout(
          supabase.auth.getSession(),
          5000,
          { timeout: true }
        )

        if (!ativo) return

        if (resultado?.timeout) {
          console.warn('Supabase getSession demorou demais. Liberando tela.')
          const local=offlineUser();usuarioRef.current=local;setUser(local)
          return
        }

        const session = resultado?.data?.session

        if (session?.user) {
          const usuario = await montarUsuario(session.user)

          if (ativo) {
            usuarioRef.current = usuario
            setUser(usuario)
          }
        } else {
          if (ativo) {
            const local = !navigator.onLine ? offlineUser() : null
            usuarioRef.current = local
            setUser(local)
          }
        }
      } catch (err) {
        console.error('Erro ao carregar sessão:', err)

        if (ativo) {
          usuarioRef.current = null
          setUser(null)
        }
      } finally {
        if (ativo) {
          setLoading(false)
        }
      }
    }

    carregarSessao()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      // Run database calls after the auth callback releases its internal lock.
      setTimeout(async () => {
      if (!ativo) return
      if(event==='SIGNED_OUT' && navigator.onLine)clearProfile()
      if(!navigator.onLine && event!=='SIGNED_OUT'){const local=offlineUser();if(local){usuarioRef.current=local;setUser(local);setLoading(false);return}}
      try {
        if (session?.user) {
          // TOKEN_REFRESHED dispara sozinho (renovação automática do
          // Supabase, sem nenhuma ação do usuário) e não tem relação
          // com o profile — refazer a busca aqui só criava uma chance a
          // mais de dar timeout com sinal ruim em campo e trocar o nome
          // certo pelo nome chutado do e-mail. Só rebuscamos o profile
          // quando é de fato um usuário novo entrando (troca de conta)
          // ou quando ainda não tínhamos ninguém carregado.
          const mesmoUsuario = usuarioRef.current && usuarioRef.current.id === session.user.id
          if (mesmoUsuario && event === 'TOKEN_REFRESHED') {
            return
          }

          const usuario = await montarUsuario(session.user)

          if (ativo) {
            usuarioRef.current = usuario
            setUser(usuario)
          }
        } else {
          if (ativo) {
            usuarioRef.current = null
            setUser(null)
          }
        }
      } catch (err) {
        console.error('Erro ao atualizar sessão:', err)

        if (ativo) {
          usuarioRef.current = null
          setUser(null)
        }
      } finally {
        if (ativo) {
          setLoading(false)
        }
      }
      }, 0)
    })

    const recheck = () => carregarSessao()
    window.addEventListener('online',recheck)
    return () => {
      window.removeEventListener('online',recheck)
      ativo = false
      subscription?.unsubscribe()
    }
  }, [])

  const login = useCallback(async (email, password) => {
    setLoading(true)
    setError(null)

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (error) {
        setError('E-mail ou senha incorretos')
        setUser(null)
        setLoading(false)
        return false
      }

      setShowSplash(true)

      const usuario = await montarUsuario(data.user)

      usuarioRef.current = usuario
      setUser(usuario)
      setLoading(false)

      setTimeout(() => {
        setShowSplash(false)
      }, 1200)

      return true
    } catch (err) {
      console.error('Erro ao fazer login:', err)
      setError(err?.message || 'Erro ao entrar. Tente novamente.')
      usuarioRef.current = null
      setUser(null)
      setLoading(false)
      setShowSplash(false)
      return false
    }
  }, [])

  const logout = useCallback(async () => {
    try {
      setLoading(true)
      clearProfile()
      await supabase.auth.signOut({ scope: 'local' })
      usuarioRef.current = null
      setUser(null)
    } catch (err) {
      console.error('Erro ao sair:', err)
      usuarioRef.current = null
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        error,
        login,
        logout,
        showSplash,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  return useContext(AuthContext)
}