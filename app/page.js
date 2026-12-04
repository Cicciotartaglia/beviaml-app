'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../lib/supabase'
import { TABLES, getVacationTables } from '../lib/tableNames'

export default function LoginPage() {
  const router = useRouter()

  const [sessionLoading, setSessionLoading] = useState(true)
  const [vacationName, setVacationName] = useState('')
  const [vacationSlug, setVacationSlug] = useState(null)
  const [sessionTables, setSessionTables] = useState(null)

  // Filtro "trucezze": se true nasconde le frasi spinte
  const [safeMode, setSafeMode] = useState(true)

  const [existingUsers, setExistingUsers] = useState([])
  const [nickname, setNickname] = useState('')
  const [peso, setPeso] = useState('')
  const [altezza, setAltezza] = useState('')
  const [loading, setLoading] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    let active = true

    async function loadSessionAndUsers() {
      try {
        const { data: cfgRows, error: cfgErr } = await supabase
          .from(TABLES.appConfig)
          .select('key, value, text_value')
          .in('key', ['active_vacation_slug', 'safe_mode'])

        if (!active) return

        const slugRow = cfgRows?.find((r) => r.key === 'active_vacation_slug')
        const safeRow = cfgRows?.find((r) => r.key === 'safe_mode')

        // Se safe_mode non è ancora stato creato su DB, default false (mostra frasi)
        setSafeMode(Boolean(safeRow?.value))

        const slug = (slugRow?.text_value || '').trim()
        if (cfgErr || !slug) {
          router.replace('/standby')
          return
        }

        const tables = getVacationTables(slug)
        setVacationSlug(slug)
        setSessionTables(tables)

        const [{ data: vacData }, { data: usersData }] = await Promise.all([
          supabase
            .from('vacations')
            .select('title')
            .eq('slug', slug)
            .maybeSingle(),
          supabase
            .from(tables.users)
            .select('id, nickname')
            .order('nickname', { ascending: true }),
        ])

        if (!active) return

        if (vacData?.title) setVacationName(vacData.title)
        setExistingUsers(usersData || [])
      } catch (err) {
        console.error('Errore caricamento sessione e utenti:', err)
        if (active) {
          setErrorMsg('Errore nel caricamento della sessione. Ricarica la pagina.')
        }
      } finally {
        if (active) {
          setSessionLoading(false)
        }
      }
    }

    loadSessionAndUsers()
    return () => {
      active = false
    }
  }, [router])

  function handleSelectExistingUser(user) {
    if (!vacationSlug) return
    localStorage.setItem('user_id', String(user.id))
    localStorage.setItem('active_vacation_slug', vacationSlug)
    router.push('/home')
  }

  async function handleCreateProfile(e) {
    e.preventDefault()
    setErrorMsg('')

    const cleanNickname = nickname.trim()
    if (!cleanNickname || !sessionTables || !vacationSlug) return

    const alreadyExists = existingUsers.some(
      (u) => u.nickname.trim().toLowerCase() === cleanNickname.toLowerCase()
    )

    if (alreadyExists) {
      setErrorMsg('Questo nome esiste già: selezionalo dalla lista qui sopra.')
      return
    }

    const pesoNum = parseFloat(peso)
    const altezzaNum = parseFloat(altezza)

    if (!pesoNum || pesoNum < 30 || pesoNum > 250 || !altezzaNum || altezzaNum < 120 || altezzaNum > 230) {
      setErrorMsg('Inserisci peso (30-250 kg) e altezza (120-230 cm) validi.')
      return
    }

    setLoading(true)

    const { data: newUser, error: insertError } = await supabase
      .from(sessionTables.users)
      .insert({
        nickname: cleanNickname,
        peso_kg: pesoNum,
        altezza_cm: altezzaNum,
      })
      .select()
      .single()

    setLoading(false)

    if (insertError || !newUser) {
      setErrorMsg('Errore durante la creazione del profilo. Riprova.')
      return
    }

    localStorage.setItem('user_id', String(newUser.id))
    localStorage.setItem('active_vacation_slug', vacationSlug)
    router.push('/home')
  }

  // Calcolo frase peso: < 65 kg | 65 - 85 kg | > 85 kg (solo se filtro disattivato)
  const parsedWeight = parseFloat(peso)
  let weightRoast = null

  if (!safeMode && !Number.isNaN(parsedWeight) && parsedWeight >= 30 && parsedWeight <= 250) {
    if (parsedWeight < 65) {
      weightRoast = 'Più leggero di un bambino in Africa'
    } else if (parsedWeight <= 85) {
      weightRoast = 'Dio va, un bronzo di Riace'
    } else {
      weightRoast = 'Troppo pesante anche per Babbude'
    }
  }

  if (sessionLoading) {
    return (
      <main
        style={{
          minHeight: '100vh',
          backgroundColor: '#000000',
          color: '#8E8E93',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.95rem',
          fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", sans-serif',
        }}
      >
        Caricamento...
      </main>
    )
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        backgroundColor: '#000000',
        color: '#F5F5F7',
        padding: '2.5rem 1.25rem 3.5rem',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", sans-serif',
      }}
    >
      <div style={{ width: '100%', maxWidth: '420px' }}>
        {/* HEADER */}
        <header style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <div
            style={{
              display: 'inline-block',
              padding: '0.3rem 0.75rem',
              borderRadius: '999px',
              backgroundColor: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              fontSize: '0.72rem',
              fontWeight: 600,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              color: '#8E8E93',
              marginBottom: '0.75rem',
            }}
          >
            {vacationName || 'Sessione attiva'}
          </div>

          <h1
            style={{
              fontSize: '2.6rem',
              fontWeight: 800,
              letterSpacing: '-0.04em',
              lineHeight: 1.05,
              margin: 0,
              color: '#F5F5F7',
            }}
          >
            Beviaml
          </h1>

          <p
            style={{
              margin: '0.5rem 0 0',
              fontSize: '0.92rem',
              color: '#8E8E93',
            }}
          >
            Seleziona il tuo profilo o creane uno nuovo.
          </p>
        </header>

        {/* CARD UTENTI ESISTENTI */}
        {existingUsers.length > 0 && (
          <section
            style={{
              backgroundColor: '#111113',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderRadius: '22px',
              padding: '1.2rem',
              marginBottom: '1rem',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '0.85rem',
              }}
            >
              <span
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.07em',
                  color: '#8E8E93',
                }}
              >
                Partecipanti attivi
              </span>

              <span
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 600,
                  color: '#636366',
                }}
              >
                {existingUsers.length}
              </span>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: '0.6rem',
              }}
            >
              {existingUsers.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => handleSelectExistingUser(u)}
                  style={{
                    backgroundColor: '#1C1C1E',
                    color: '#F5F5F7',
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                    borderRadius: '14px',
                    padding: '0.8rem 0.85rem',
                    fontSize: '0.95rem',
                    fontWeight: 600,
                    letterSpacing: '-0.01em',
                    textAlign: 'center',
                    cursor: 'pointer',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {u.nickname}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* CARD CREAZIONE NUOVO PROFILO */}
        <section
          style={{
            backgroundColor: '#111113',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            borderRadius: '22px',
            padding: '1.2rem',
          }}
        >
          <div
            style={{
              fontSize: '0.75rem',
              fontWeight: 600,
              textTransform: 'uppercase',
              letterSpacing: '0.07em',
              color: '#8E8E93',
              marginBottom: '0.9rem',
            }}
          >
            {existingUsers.length > 0 ? 'Nuovo profilo' : 'Crea profilo'}
          </div>

          <form onSubmit={handleCreateProfile} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div>
              <label
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 500,
                  color: '#8E8E93',
                  marginBottom: '0.4rem',
                }}
              >
                Nickname
              </label>
              <input
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                required
                placeholder="Es. Marco"
                style={{
                  width: '100%',
                  padding: '0.78rem 0.9rem',
                  fontSize: '1rem',
                  borderRadius: '14px',
                  border: '1px solid rgba(255, 255, 255, 0.1)',
                  backgroundColor: '#1C1C1E',
                  color: '#F5F5F7',
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 500,
                    color: '#8E8E93',
                    marginBottom: '0.4rem',
                  }}
                >
                  Peso (kg)
                </label>
                <input
                  type="number"
                  value={peso}
                  onChange={(e) => setPeso(e.target.value)}
                  required
                  min="30"
                  max="250"
                  step="0.5"
                  placeholder="75"
                  style={{
                    width: '100%',
                    padding: '0.78rem 0.9rem',
                    fontSize: '1rem',
                    borderRadius: '14px',
                    border: '1px solid rgba(255, 255, 255, 0.1)',
                    backgroundColor: '#1C1C1E',
                    color: '#F5F5F7',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label
                  style={{
                    display: 'block',
                    fontSize: '0.8rem',
                    fontWeight: 500,
                    color: '#8E8E93',
                    marginBottom: '0.4rem',
                  }}
                >
                  Altezza (cm)
                </label>
                <input
                  type="number"
                  value={altezza}
                  onChange={(e) => setAltezza(e.target.value)}
                  required
                  min="120"
                  max="230"
                  placeholder="178"
                  style={{
                    width: '100%',
                    padding: '0.78rem 0.9rem',
                    fontSize: '1rem',
                    borderRadius: '14px',
                    border: '1px solid rgba(255, 255, 255, 0.1)',
                    backgroundColor: '#1C1C1E',
                    color: '#F5F5F7',
                    outline: 'none',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            {/* FRASE PESO (< 65 kg | 65 - 85 kg | > 85 kg) SOLO SE FILTRO DISATTIVATO */}
            {weightRoast && (
              <div
                style={{
                  backgroundColor: 'rgba(255, 159, 10, 0.1)',
                  border: '1px solid rgba(255, 159, 10, 0.28)',
                  borderRadius: '14px',
                  padding: '0.75rem 0.9rem',
                  fontSize: '0.88rem',
                  fontWeight: 500,
                  color: '#FFD60A',
                  lineHeight: 1.4,
                }}
              >
                {weightRoast}
              </div>
            )}

            {errorMsg && (
              <div
                style={{
                  backgroundColor: 'rgba(255, 69, 58, 0.12)',
                  border: '1px solid rgba(255, 69, 58, 0.3)',
                  borderRadius: '12px',
                  padding: '0.7rem 0.85rem',
                  fontSize: '0.85rem',
                  color: '#FF453A',
                }}
              >
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                marginTop: '0.25rem',
                padding: '0.88rem',
                fontSize: '1rem',
                fontWeight: 700,
                letterSpacing: '-0.01em',
                borderRadius: '14px',
                border: 'none',
                backgroundColor: '#F5F5F7',
                color: '#000000',
                cursor: loading ? 'not-allowed' : 'pointer',
                opacity: loading ? 0.6 : 1,
              }}
            >
              {loading ? 'Creazione...' : 'Crea profilo ed entra'}
            </button>
          </form>
        </section>
      </div>
    </main>
  )
}