'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import BacGauge from '../../components/BacGaugeRound'
import BottomNav from '../../components/BottomNav'
import {
  TABLES,
  getVacationTables
} from '../../lib/tableNames'

/*
===============================================================================
HOMEPAGE BEVIAML
===============================================================================

Questa pagina mostra:
1. Il nome dell'utente e le opzioni per cambiare profilo o vedere le vacanze passate.
2. Il tachimetro con il valore stimato di alcolemia (BAC) e il tempo per tornare sobrio.
3. Una frase ironica in base alla fascia alcolica raggiunta.
4. La pulsantiera per registrare birre, drink/cocktail, shot e le bevute personali.
5. La possibilità di registrare una bevuta anche in ritardo (da 1 a 12 ore fa).
6. L'ultimo drink registrato oggi (con possibilità di annullarlo se inserito per errore).

===============================================================================
*/

export default function HomePage() {
  const router = useRouter()

  // ============================================================================
  // STATO UTENTE E SESSIONE
  // ============================================================================

  const [user, setUser] = useState(null)
  const [sessionTables, setSessionTables] = useState(null)
  const [sessionResolved, setSessionResolved] = useState(false)
  const [vacationTimezone, setVacationTimezone] = useState('Europe/Rome')

  // ============================================================================
  // STATO BEVANDE E REGISTRAZIONI
  // ============================================================================

  const [drinks, setDrinks] = useState([])
  const [logs, setLogs] = useState([])
  const [phrases, setPhrases] = useState([])

  // ============================================================================
  // STATO ALCOLEMIA E FRASE
  // ============================================================================

  const [bac, setBac] = useState(0)
  const [soberText, setSoberText] = useState('')
  const [currentPhrase, setCurrentPhrase] = useState('')
  const [currentCategory, setCurrentCategory] = useState('')

  // ============================================================================
  // STATO MODALE / PANNELO SELEZIONE BEVANDA
  // ============================================================================

  const [activeDrinkType, setActiveDrinkType] = useState(null) // 'beer' | 'cocktail' | 'shot' | 'mine' | null
  const [delayHours, setDelayHours] = useState(0) // 0 = Adesso, 1..12 = ore fa
  const [isSaving, setIsSaving] = useState(false)

  // ============================================================================
  // 1. VERIFICA SESSIONE ATTIVA E UTENTE LOGGATO
  // ============================================================================

  useEffect(() => {
    let cancelled = false

    async function resolveActiveSession() {
      try {
        const storedUserId = localStorage.getItem('user_id')
        const storedSlug = localStorage.getItem('active_vacation_slug')

        if (!storedUserId) {
          router.replace('/')
          return
        }

        const { data: cfg, error: cfgErr } = await supabase
          .from(TABLES.appConfig)
          .select('text_value')
          .eq('key', 'active_vacation_slug')
          .maybeSingle()

        if (cancelled) return

        const activeSlug = (cfg?.text_value || '').trim()

        if (cfgErr || !activeSlug) {
          router.replace('/standby')
          return
        }

        // Se l'utente era loggato su una vecchia sessione, torna al login
        if (storedSlug && storedSlug !== activeSlug) {
          localStorage.removeItem('user_id')
          localStorage.setItem('active_vacation_slug', activeSlug)
          router.replace('/')
          return
        }

        const tables = getVacationTables(activeSlug)
        setSessionTables(tables)

        const [{ data: vacData }, { data: userData, error: userErr }] = await Promise.all([
          supabase
            .from('vacations')
            .select('timezone')
            .eq('slug', activeSlug)
            .maybeSingle(),
          supabase
            .from(tables.users)
            .select('*')
            .eq('id', storedUserId)
            .maybeSingle()
        ])

        if (cancelled) return

        if (userErr || !userData) {
          localStorage.removeItem('user_id')
          router.replace('/')
          return
        }

        if (vacData?.timezone) {
          setVacationTimezone(vacData.timezone)
        }

        setUser(userData)
        setSessionResolved(true)
      } catch (err) {
        console.error('Errore verifica sessione Home:', err)
        if (!cancelled) {
          router.replace('/')
        }
      }
    }

    resolveActiveSession()

    return () => {
      cancelled = true
    }
  }, [router])

  // ============================================================================
  // 2. CARICAMENTO DRINKS, LOG E FRASI
  // ============================================================================

  useEffect(() => {
    if (!sessionResolved || !user || !sessionTables) return

    async function loadData() {
      const [{ data: drinksData }, { data: phrasesData }] = await Promise.all([
        supabase
          .from(TABLES.drinks)
          .select('*')
          .eq('is_active', true)
          .order('id', { ascending: true }),
        supabase
          .from(TABLES.phrases)
          .select('*')
          .eq('is_active', true)
      ])

      const safeDrinks = drinksData || []
      const safePhrases = phrasesData || []

      setDrinks(safeDrinks)
      setPhrases(safePhrases)

      await refreshLogsAndBac(user, safeDrinks, safePhrases, sessionTables)
    }

    loadData()
  }, [sessionResolved, user, sessionTables])

  // ============================================================================
  // 3. AGGIORNAMENTO PERIODICO BAC (OGNI 30 SECONDI)
  // ============================================================================

  useEffect(() => {
    if (!user || drinks.length === 0) return

    const interval = setInterval(() => {
      recalculateBac(user, logs, drinks, phrases)
    }, 30000)

    return () => clearInterval(interval)
  }, [user, logs, drinks, phrases])

  // ============================================================================
  // FUNZIONI DI CALCOLO BAC E GIORNATA 08:00 -> 08:00
  // ============================================================================

  function getAlcoholDayStart(referenceDate = new Date()) {
    const start = new Date(referenceDate)
    start.setHours(8, 0, 0, 0)
    if (referenceDate.getHours() < 8) {
      start.setDate(start.getDate() - 1)
    }
    return start
  }

  function getWidmarkFactor(userObj) {
    const weight = Number(userObj?.peso_kg) || 70
    const height = Number(userObj?.altezza_cm) || 175
    const bmi = weight / Math.pow(height / 100, 2)
    return Math.max(0.55, Math.min(0.75, 0.78 - 0.004 * bmi))
  }

  function gramsOfAlcohol(drink) {
    return Number(drink.volume_ml) * (Number(drink.perc_alc) / 100) * 0.789
  }

  function getBacCategory(bacValue) {
    if (bacValue < 0.05) return 'sober'
    if (bacValue < 0.5) return 'tipsy'
    if (bacValue < 1.0) return 'drunk'
    if (bacValue < 1.5) return 'wasted'
    return 'legend'
  }

  function formatSoberTime(bacValue) {
    if (bacValue <= 0.01) {
      return 'Completamente sobrio'
    }
    const eliminationRate = 0.15 // g/L all'ora
    const hoursToSober = bacValue / eliminationRate
    const totalMinutes = Math.round(hoursToSober * 60)
    const hours = Math.floor(totalMinutes / 60)
    const minutes = totalMinutes % 60

    if (hours === 0) {
      return `Sobrio tra circa ${minutes} min`
    }
    if (minutes === 0) {
      return `Sobrio tra circa ${hours} h`
    }
    return `Sobrio tra circa ${hours} h ${minutes} min`
  }

  function recalculateBac(currentUser, currentLogs, currentDrinks, currentPhrases) {
    const now = Date.now()
    const dayStart = getAlcoholDayStart(new Date(now))

    // Consideriamo le bevute delle ultime 24 ore per calcolare l'alcolemia attuale
    const recentLogs = currentLogs
      .filter((l) => new Date(l.created_at).getTime() >= dayStart.getTime() - 12 * 3600 * 1000)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())

    const weight = Number(currentUser.peso_kg) || 70
    const r = getWidmarkFactor(currentUser)
    const beta = 0.15 // smaltimento g/L per ora

    let currentBac = 0
    let lastTime = null

    for (const log of recentLogs) {
      const logTime = new Date(log.created_at).getTime()
      if (logTime > now) continue

      const drink = currentDrinks.find((d) => String(d.id) === String(log.drink_id))
      if (!drink) continue

      if (lastTime !== null) {
        const elapsedHours = Math.max(0, (logTime - lastTime) / (1000 * 60 * 60))
        currentBac = Math.max(0, currentBac - beta * elapsedHours)
      }

      const grams = gramsOfAlcohol(drink)
      currentBac += grams / (weight * r)
      lastTime = logTime
    }

    if (lastTime !== null) {
      const elapsedSinceLast = Math.max(0, (now - lastTime) / (1000 * 60 * 60))
      currentBac = Math.max(0, currentBac - beta * elapsedSinceLast)
    }

    const roundedBac = Math.round(currentBac * 100) / 100
    setBac(roundedBac)
    setSoberText(formatSoberTime(roundedBac))

    const cat = getBacCategory(roundedBac)
    if (cat !== currentCategory) {
      setCurrentCategory(cat)
      const matching = currentPhrases.filter((p) => p.category === cat)
      if (matching.length > 0) {
        const randomPhrase = matching[Math.floor(Math.random() * matching.length)].text
        setCurrentPhrase(randomPhrase)
      } else {
        setCurrentPhrase('')
      }
    }

    return roundedBac
  }

  // ============================================================================
  // AGGIORNAMENTO PICCO GIORNALIERO SU SUPABASE
  // ============================================================================

  async function syncDailyPeak(currentUser, currentLogs, currentDrinks, tables) {
    if (!currentUser || !tables) return

    const now = new Date()
    const dayStart = getAlcoholDayStart(now)
    const nextDayStart = new Date(dayStart)
    nextDayStart.setDate(nextDayStart.getDate() + 1)

    const dayLogs = currentLogs
      .filter((l) => {
        const t = new Date(l.created_at).getTime()
        return t >= dayStart.getTime() && t < nextDayStart.getTime()
      })
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())

    const weight = Number(currentUser.peso_kg) || 70
    const r = getWidmarkFactor(currentUser)
    const beta = 0.15

    let runningBac = 0
    let lastTime = null
    let maxPeak = 0
    let maxPeakTime = null

    for (const log of dayLogs) {
      const logTime = new Date(log.created_at).getTime()
      const drink = currentDrinks.find((d) => String(d.id) === String(log.drink_id))
      if (!drink) continue

      if (lastTime !== null) {
        const elapsedHours = Math.max(0, (logTime - lastTime) / (1000 * 60 * 60))
        runningBac = Math.max(0, runningBac - beta * elapsedHours)
      }

      runningBac += gramsOfAlcohol(drink) / (weight * r)
      lastTime = logTime

      if (runningBac > maxPeak) {
        maxPeak = runningBac
        maxPeakTime = new Date(logTime).toISOString()
      }
    }

    const { data: existingPeak } = await supabase
      .from(tables.dailyBacPeaks)
      .select('id')
      .eq('user_id', currentUser.id)
      .eq('day_start', dayStart.toISOString())
      .maybeSingle()

    if (maxPeak <= 0) {
      if (existingPeak?.id) {
        await supabase
          .from(tables.dailyBacPeaks)
          .delete()
          .eq('id', existingPeak.id)
      }
      return
    }

    const roundedPeak = Math.round(maxPeak * 100) / 100

    if (existingPeak?.id) {
      await supabase
        .from(tables.dailyBacPeaks)
        .update({
          peak_bac: roundedPeak,
          peak_time: maxPeakTime
        })
        .eq('id', existingPeak.id)
    } else {
      await supabase
        .from(tables.dailyBacPeaks)
        .insert({
          user_id: currentUser.id,
          day_start: dayStart.toISOString(),
          peak_bac: roundedPeak,
          peak_time: maxPeakTime
        })
    }
  }

  // ============================================================================
  // RICARICA LOG DA SUPABASE
  // ============================================================================

  async function refreshLogsAndBac(currentUser, currentDrinks, currentPhrases, tables) {
    const { data: userLogs, error } = await supabase
      .from(tables.drinkLogs)
      .select('*')
      .eq('user_id', currentUser.id)
      .order('created_at', { ascending: false })

    if (error) {
      console.error('Errore caricamento drink_logs:', error)
      return []
    }

    const safeLogs = userLogs || []
    setLogs(safeLogs)
    recalculateBac(currentUser, safeLogs, currentDrinks, currentPhrases)
    return safeLogs
  }

  // ============================================================================
  // REGISTRAZIONE NUOVA BEVUTA (ANCHE CON RITARDO IN ORE)
  // ============================================================================

  async function handleLogDrink(drink) {
    if (!user || !sessionTables || isSaving) return

    setIsSaving(true)

    const drinkTimestamp = new Date(Date.now() - delayHours * 60 * 60 * 1000).toISOString()

    const { error } = await supabase
      .from(sessionTables.drinkLogs)
      .insert({
        user_id: user.id,
        drink_id: drink.id,
        created_at: drinkTimestamp
      })

    if (error) {
      console.error('Errore inserimento drink:', error)
      setIsSaving(false)
      return
    }

    const updatedLogs = await refreshLogsAndBac(user, drinks, phrases, sessionTables)
    await syncDailyPeak(user, updatedLogs, drinks, sessionTables)

    setIsSaving(false)
    setActiveDrinkType(null)
    setDelayHours(0)
  }

  // ============================================================================
  // ANNULLA ULTIMA BEVUTA DI OGGI
  // ============================================================================

  async function handleUndoLastDrink(lastLog) {
    if (!lastLog || !user || !sessionTables || isSaving) return

    setIsSaving(true)

    const { error } = await supabase
      .from(sessionTables.drinkLogs)
      .delete()
      .eq('id', lastLog.id)

    if (error) {
      console.error('Errore eliminazione drink:', error)
      setIsSaving(false)
      return
    }

    const updatedLogs = await refreshLogsAndBac(user, drinks, phrases, sessionTables)
    await syncDailyPeak(user, updatedLogs, drinks, sessionTables)

    setIsSaving(false)
  }

  // ============================================================================
  // CAMBIA PROFILO
  // ============================================================================

  function handleSwitchProfile() {
    localStorage.removeItem('user_id')
    router.push('/')
  }

  // ============================================================================
  // DATI DERIVATI PER LA UI
  // ============================================================================

  if (!sessionResolved || !user) {
    return (
      <main
        style={{
          minHeight: '100vh',
          backgroundColor: '#000',
          color: '#888',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.95rem'
        }}
      >
        Caricamento...
      </main>
    )
  }

  const dayStart = getAlcoholDayStart(new Date())
  const todayLogs = logs.filter(
    (l) => new Date(l.created_at).getTime() >= dayStart.getTime()
  )
  const lastTodayLog = todayLogs[0] || null
  const lastTodayDrink = lastTodayLog
    ? drinks.find((d) => String(d.id) === String(lastTodayLog.drink_id))
    : null

  // Bevande preferite dell'utente (più bevute in questa vacanza)
  const myDrinks = (() => {
    const counts = {}
    for (const l of logs) {
      counts[l.drink_id] = (counts[l.drink_id] || 0) + 1
    }
    return drinks
      .filter((d) => counts[d.id] > 0)
      .sort((a, b) => (counts[b.id] || 0) - (counts[a.id] || 0))
  })()

  const displayedDrinks =
    activeDrinkType === 'mine'
      ? myDrinks
      : activeDrinkType
        ? drinks.filter((d) => d.category === activeDrinkType)
        : []

  function formatHourMinute(isoString) {
    return new Date(isoString).toLocaleTimeString('it-IT', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: vacationTimezone
    })
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        backgroundColor: '#000',
        color: '#fff',
        padding: '1.25rem 1rem 5.5rem',
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", Arial, sans-serif'
      }}
    >
      <div style={{ maxWidth: '480px', margin: '0 auto' }}>
        {/* HEADER */}
        <header
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '1rem'
          }}
        >
          <div>
            <div style={{ fontSize: '0.75rem', color: '#888', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              Ciao
            </div>
            <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800 }}>
              {user.nickname}
            </h1>
          </div>

          <div style={{ display: 'flex', gap: '0.5rem' }}>
            <button
              type="button"
              onClick={() => router.push('/vacanze')}
              style={{
                backgroundColor: '#141416',
                color: '#ccc',
                border: '1px solid #28282c',
                borderRadius: '10px',
                padding: '0.5rem 0.75rem',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Archivio
            </button>

            <button
              type="button"
              onClick={handleSwitchProfile}
              style={{
                backgroundColor: '#141416',
                color: '#ccc',
                border: '1px solid #28282c',
                borderRadius: '10px',
                padding: '0.5rem 0.75rem',
                fontSize: '0.8rem',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Cambia
            </button>
          </div>
        </header>

        {/* TACHIMETRO BAC */}
        <section
          style={{
            backgroundColor: '#0d0d0f',
            border: '1px solid #1f1f23',
            borderRadius: '20px',
            padding: '1.25rem 1rem 1.5rem',
            marginBottom: '1rem'
          }}
        >
          <BacGauge bac={bac} soberText={soberText} />

          {currentPhrase && (
            <p
              style={{
                margin: '1rem 0 0',
                textAlign: 'center',
                fontSize: '0.9rem',
                color: '#bbb',
                fontStyle: 'italic'
              }}
            >
              “{currentPhrase}”
            </p>
          )}
        </section>

        {/* PULSANTIERA CATEGORIE */}
        <section style={{ marginBottom: '1.25rem' }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              gap: '0.55rem'
            }}
          >
            {[
              { id: 'beer', label: 'Birra', emoji: '🍺' },
              { id: 'cocktail', label: 'Drink', emoji: '🍸' },
              { id: 'shot', label: 'Shot', emoji: '🥃' },
              { id: 'mine', label: 'I miei', emoji: '⭐' }
            ].map((btn) => {
              const isSelected = activeDrinkType === btn.id
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    if (isSelected) {
                      setActiveDrinkType(null)
                    } else {
                      setActiveDrinkType(btn.id)
                      setDelayHours(0)
                    }
                  }}
                  style={{
                    backgroundColor: isSelected ? '#ffffff' : '#121215',
                    color: isSelected ? '#000000' : '#ffffff',
                    border: isSelected ? '1px solid #ffffff' : '1px solid #26262a',
                    borderRadius: '14px',
                    padding: '0.85rem 0.4rem',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: '0.35rem',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.82rem'
                  }}
                >
                  <span style={{ fontSize: '1.45rem', lineHeight: 1 }}>{btn.emoji}</span>
                  <span>{btn.label}</span>
                </button>
              )
            })}
          </div>
        </section>

        {/* PANNELLO SELEZIONE DRINK + ORARIO (RITARDO) */}
        {activeDrinkType && (
          <section
            style={{
              backgroundColor: '#111114',
              border: '1px solid #2a2a2f',
              borderRadius: '18px',
              padding: '1rem',
              marginBottom: '1.25rem'
            }}
          >
            {/* SELETTORE ORE DI RITARDO */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '0.75rem',
                paddingBottom: '0.85rem',
                marginBottom: '0.85rem',
                borderBottom: '1px solid #222226'
              }}
            >
              <span style={{ fontSize: '0.85rem', color: '#bbb', fontWeight: 600 }}>
                🕒 Quando l’hai bevuto?
              </span>

              <select
                value={delayHours}
                onChange={(e) => setDelayHours(Number(e.target.value))}
                style={{
                  backgroundColor: delayHours > 0 ? '#262010' : '#1a1a1e',
                  color: delayHours > 0 ? '#FFD60A' : '#fff',
                  border: delayHours > 0 ? '1px solid #FFD60A' : '1px solid #333',
                  borderRadius: '10px',
                  padding: '0.45rem 0.65rem',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                <option value={0}>Adesso</option>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((h) => (
                  <option key={h} value={h}>
                    {h === 1 ? '1 ora fa' : `${h} ore fa`}
                  </option>
                ))}
              </select>
            </div>

            {/* LISTA BEVANDE */}
            {displayedDrinks.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                {displayedDrinks.map((drink) => (
                  <button
                    key={drink.id}
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleLogDrink(drink)}
                    style={{
                      backgroundColor: '#18181c',
                      color: '#fff',
                      border: '1px solid #28282e',
                      borderRadius: '12px',
                      padding: '0.75rem 0.9rem',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: isSaving ? 'not-allowed' : 'pointer',
                      textAlign: 'left'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                      <span style={{ fontSize: '1.35rem' }}>{drink.emoji}</span>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>{drink.name}</div>
                        <div style={{ fontSize: '0.78rem', color: '#888' }}>
                          {drink.volume_ml} ml · {drink.perc_alc}%
                        </div>
                      </div>
                    </div>

                    <span
                      style={{
                        fontSize: '0.82rem',
                        fontWeight: 700,
                        color: '#0A84FF'
                      }}
                    >
                      + Aggiungi
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div style={{ textAlign: 'center', color: '#777', fontSize: '0.88rem', padding: '1rem 0' }}>
                Nessuna bevanda trovata in questa categoria.
              </div>
            )}
          </section>
        )}

        {/* ULTIMA BEVUTA DI OGGI */}
        {lastTodayLog && (
          <section
            style={{
              backgroundColor: '#0e0e11',
              border: '1px solid #202024',
              borderRadius: '14px',
              padding: '0.85rem 1rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span style={{ fontSize: '1.3rem' }}>{lastTodayDrink?.emoji || '🍹'}</span>
              <div>
                <div style={{ fontSize: '0.75rem', color: '#888' }}>
                  Ultima bevuta · {formatHourMinute(lastTodayLog.created_at)}
                </div>
                <div style={{ fontSize: '0.92rem', fontWeight: 700 }}>
                  {lastTodayDrink?.name || 'Bevuta'}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={isSaving}
              onClick={() => handleUndoLastDrink(lastTodayLog)}
              style={{
                backgroundColor: '#241414',
                color: '#ff6b6b',
                border: '1px solid #442222',
                borderRadius: '8px',
                padding: '0.4rem 0.65rem',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Annulla
            </button>
          </section>
        )}
      </div>

      {/* BARRA DI NAVIGAZIONE IN BASSO */}
      <BottomNav showVacanza={true} />
    </main>
  )
}