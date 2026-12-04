'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import BacPreviewShowcase from '../../components/BacPreviewShowcase'
import BottomNav from '../../components/BottomNav'
import {
  TABLES,
  getVacationTables
} from '../../lib/tableNames'

export default function HomePage() {
  const router = useRouter()

  const fontStack =
    '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif'

  // ============================================================================
  // STATO UTENTE E SESSIONE
  // ============================================================================

  const [user, setUser] = useState(null)
  const [sessionTables, setSessionTables] = useState(null)
  const [sessionResolved, setSessionResolved] = useState(false)
  const [vacationTimezone, setVacationTimezone] = useState('Europe/Rome')

  // ============================================================================
  // MENU A TENDINA HEADER (Cambia utente / Archivio / Admin)
  // ============================================================================

  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef(null)

  useEffect(() => {
    function handleClickOutside(e) {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false)
      }
    }
    if (menuOpen) {
      document.addEventListener('mousedown', handleClickOutside)
    }
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [menuOpen])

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
  const [currentPhraseKey, setCurrentPhraseKey] = useState('')

  // ============================================================================
  // STATO INTERAZIONE 1-TAP & SHEET BEVUTA PASSATA
  // ============================================================================

  const [selectedCategory, setSelectedCategory] = useState('all') // 'all' | 'beer' | 'cocktail' | 'shot'
  const [isSaving, setIsSaving] = useState(false)
  const [toastInfo, setToastInfo] = useState(null)

  const [pastSheetOpen, setPastSheetOpen] = useState(false)
  const [pastHoursAgo, setPastHoursAgo] = useState(1)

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

  useEffect(() => {
    if (!toastInfo) return
    const timer = setTimeout(() => setToastInfo(null), 5000)
    return () => clearTimeout(timer)
  }, [toastInfo])

  // ============================================================================
  // CALCOLO BAC, GIORNATA 08:00 -> 08:00 E CATEGORIA FRASE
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

  function formatSoberTime(bacValue) {
    if (bacValue <= 0.01) {
      return 'Completamente sobrio'
    }
    const eliminationRate = 0.15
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

  function resolvePhraseCategory(bacValue, todayLogsList, currentDrinks) {
    let todayBeerMl = 0
    let todayCocktailCount = 0

    for (const log of todayLogsList) {
      const drink = currentDrinks.find((d) => String(d.id) === String(log.drink_id))
      if (!drink) continue

      if (drink.category === 'beer') {
        todayBeerMl += Number(drink.volume_ml) || 0
      } else if (drink.category === 'cocktail') {
        todayCocktailCount += 1
      }
    }

    if (todayBeerMl >= 2500) {
      return 'BIRRA'
    }

    if (todayCocktailCount > 4) {
      return 'COCKTAIL'
    }

    if (bacValue < 0.5) return 'SOBRIO'
    if (bacValue < 1.0) return 'MEDIO BAC'
    if (bacValue < 1.5) return 'ALTO BAC'
    return 'LEGGENDA'
  }

  function recalculateBac(currentUser, currentLogs, currentDrinks, currentPhrases) {
    const now = Date.now()
    const dayStart = getAlcoholDayStart(new Date(now))
    const nextDayStart = new Date(dayStart)
    nextDayStart.setDate(nextDayStart.getDate() + 1)

    const todayLogsList = currentLogs.filter((l) => {
      const t = new Date(l.created_at).getTime()
      return t >= dayStart.getTime() && t < nextDayStart.getTime()
    })

    const recentLogs = currentLogs
      .filter((l) => new Date(l.created_at).getTime() >= dayStart.getTime() - 12 * 3600 * 1000)
      .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())

    const weight = Number(currentUser.peso_kg) || 70
    const r = getWidmarkFactor(currentUser)
    const beta = 0.15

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

    const targetCategory = resolvePhraseCategory(roundedBac, todayLogsList, currentDrinks)
    const stateKey = `${targetCategory}__${todayLogsList.length}`

    if (stateKey !== currentPhraseKey) {
      setCurrentPhraseKey(stateKey)
      const matching = currentPhrases.filter(
        (p) => String(p.category || '').trim().toUpperCase() === targetCategory
      )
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
  // REGISTRAZIONE ISTANTANEA 1-TAP (O CON RITARDO DALLO SHEET)
  // ============================================================================

  async function handleQuickLog(drink, hoursAgo = 0) {
    if (!user || !sessionTables || isSaving) return

    setIsSaving(true)

    const drinkTimestamp = new Date(Date.now() - hoursAgo * 60 * 60 * 1000).toISOString()

    const { data: insertedRow, error } = await supabase
      .from(sessionTables.drinkLogs)
      .insert({
        user_id: user.id,
        drink_id: drink.id,
        created_at: drinkTimestamp
      })
      .select('id')
      .single()

    if (error) {
      console.error('Errore inserimento drink:', error)
      setIsSaving(false)
      return
    }

    const updatedLogs = await refreshLogsAndBac(user, drinks, phrases, sessionTables)
    await syncDailyPeak(user, updatedLogs, drinks, sessionTables)

    setIsSaving(false)
    setPastSheetOpen(false)
    setToastInfo({
      logId: insertedRow?.id,
      name: drink.name,
      emoji: drink.emoji,
      subtitle: hoursAgo > 0 ? `Registrato (${hoursAgo}h fa)` : 'Registrato ora'
    })
  }

  // ============================================================================
  // ELIMINA / ANNULLA UNA BEVUTA DALLO STORICO
  // ============================================================================

  async function handleDeleteLog(logId) {
    if (!logId || !user || !sessionTables || isSaving) return

    setIsSaving(true)

    const { error } = await supabase
      .from(sessionTables.drinkLogs)
      .delete()
      .eq('id', logId)

    if (error) {
      console.error('Errore eliminazione drink:', error)
      setIsSaving(false)
      return
    }

    const updatedLogs = await refreshLogsAndBac(user, drinks, phrases, sessionTables)
    await syncDailyPeak(user, updatedLogs, drinks, sessionTables)

    if (toastInfo?.logId === logId) {
      setToastInfo(null)
    }

    setIsSaving(false)
  }

  // ============================================================================
  // AZIONI MENU A TENDINA
  // ============================================================================

  function handleSwitchProfile() {
    setMenuOpen(false)
    localStorage.removeItem('user_id')
    router.push('/')
  }

  // ============================================================================
  // LOADING STATE
  // ============================================================================

  if (!sessionResolved || !user) {
    return (
      <main
        style={{
          minHeight: '100vh',
          backgroundColor: '#000000',
          color: '#8E8E93',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '15px',
          fontFamily: fontStack
        }}
      >
        Caricamento...
      </main>
    )
  }

  // ============================================================================
  // DATI DERIVATI PER LA UI
  // ============================================================================

  const dayStart = getAlcoholDayStart(new Date())
  const todayLogs = logs
    .filter((l) => new Date(l.created_at).getTime() >= dayStart.getTime())
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

  const usageCounts = {}
  for (const l of logs) {
    usageCounts[l.drink_id] = (usageCounts[l.drink_id] || 0) + 1
  }

  const filteredDrinks = drinks
    .filter((d) => selectedCategory === 'all' || d.category === selectedCategory)
    .sort((a, b) => (usageCounts[b.id] || 0) - (usageCounts[a.id] || 0))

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
        backgroundColor: '#000000',
        color: '#FFFFFF',
        padding: '18px 16px 104px',
        fontFamily: fontStack
      }}
    >
      <div style={{ maxWidth: '460px', margin: '0 auto' }}>
        {/* ====================================================================
            TOAST iOS IN ALTO (FEEDBACK IMMEDIATO + ANNULLA)
        ==================================================================== */}
        {toastInfo && (
          <div
            style={{
              position: 'fixed',
              top: '14px',
              left: '50%',
              transform: 'translateX(-50%)',
              width: 'calc(100% - 32px)',
              maxWidth: '428px',
              backgroundColor: 'rgba(28, 28, 30, 0.92)',
              backdropFilter: 'blur(24px)',
              WebkitBackdropFilter: 'blur(24px)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: '999px',
              padding: '10px 14px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.65)',
              zIndex: 80
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
              <span style={{ fontSize: '20px' }}>{toastInfo.emoji}</span>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontSize: '14px',
                    fontWeight: 600,
                    color: '#FFFFFF',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis'
                  }}
                >
                  {toastInfo.name}
                </div>
                <div style={{ fontSize: '11px', color: '#30D158', fontWeight: 500 }}>
                  {toastInfo.subtitle} · {bac.toFixed(2)} g/L
                </div>
              </div>
            </div>

            {toastInfo.logId && (
              <button
                type="button"
                disabled={isSaving}
                onClick={() => handleDeleteLog(toastInfo.logId)}
                style={{
                  flexShrink: 0,
                  backgroundColor: 'rgba(255, 69, 58, 0.16)',
                  color: '#FF453A',
                  border: 'none',
                  borderRadius: '999px',
                  padding: '6px 12px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                  fontFamily: fontStack
                }}
              >
                Annulla
              </button>
            )}
          </div>
        )}

        {/* ====================================================================
            HEADER iOS CON MENU A TENDINA
        ==================================================================== */}
        <header
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: '18px',
            padding: '0 2px',
            position: 'relative'
          }}
        >
          <div>
            <div
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: '#8E8E93',
                letterSpacing: '0.04em',
                textTransform: 'uppercase'
              }}
            >
              Oggi · {todayLogs.length} {todayLogs.length === 1 ? 'bevuta' : 'bevute'}
            </div>
            <h1
              style={{
                margin: '2px 0 0',
                fontSize: '30px',
                fontWeight: 700,
                letterSpacing: '-0.03em',
                lineHeight: 1.1,
                color: '#FFFFFF'
              }}
            >
              {user.nickname}
            </h1>
          </div>

          <div ref={menuRef} style={{ position: 'relative' }}>
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              aria-label="Menu opzioni"
              style={{
                width: '38px',
                height: '38px',
                borderRadius: '50%',
                backgroundColor: menuOpen ? '#2C2C2E' : '#1C1C1E',
                border: '1px solid rgba(255, 255, 255, 0.09)',
                color: '#FFFFFF',
                fontSize: '16px',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                letterSpacing: '1px'
              }}
            >
              •••
            </button>

            {menuOpen && (
              <div
                style={{
                  position: 'absolute',
                  top: '46px',
                  right: 0,
                  width: '215px',
                  backgroundColor: 'rgba(28, 28, 30, 0.92)',
                  backdropFilter: 'blur(24px)',
                  WebkitBackdropFilter: 'blur(24px)',
                  border: '1px solid rgba(255, 255, 255, 0.12)',
                  borderRadius: '16px',
                  boxShadow: '0 18px 44px rgba(0, 0, 0, 0.7)',
                  overflow: 'hidden',
                  zIndex: 60
                }}
              >
                <button
                  type="button"
                  onClick={handleSwitchProfile}
                  style={{
                    width: '100%',
                    padding: '13px 16px',
                    backgroundColor: 'transparent',
                    border: 'none',
                    borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                    color: '#FFFFFF',
                    fontSize: '14px',
                    fontWeight: 500,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontFamily: fontStack
                  }}
                >
                  <span>Cambia utente</span>
                  <span style={{ color: '#8E8E93', fontSize: '15px' }}>👤</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false)
                    router.push('/vacanze')
                  }}
                  style={{
                    width: '100%',
                    padding: '13px 16px',
                    backgroundColor: 'transparent',
                    border: 'none',
                    borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
                    color: '#FFFFFF',
                    fontSize: '14px',
                    fontWeight: 500,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontFamily: fontStack
                  }}
                >
                  <span>Archivio vacanze</span>
                  <span style={{ color: '#8E8E93', fontSize: '15px' }}>🗂️</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false)
                    router.push('/admin')
                  }}
                  style={{
                    width: '100%',
                    padding: '13px 16px',
                    backgroundColor: 'transparent',
                    border: 'none',
                    color: '#0A84FF',
                    fontSize: '14px',
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    textAlign: 'left',
                    fontFamily: fontStack
                  }}
                >
                  <span>Pannello Admin</span>
                  <span style={{ fontSize: '15px' }}>⚙️</span>
                </button>
              </div>
            )}
          </div>
        </header>

        {/* ====================================================================
            REGISTRAZIONE RAPIDA A 1 TAP (AZIONE PRINCIPALE)
        ==================================================================== */}
        <section style={{ marginBottom: '22px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '10px',
              padding: '0 2px'
            }}
          >
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                color: '#8E8E93'
              }}
            >
              Tocca per registrare
            </span>

            <button
              type="button"
              onClick={() => {
                setPastHoursAgo(1)
                setPastSheetOpen(true)
              }}
              style={{
                backgroundColor: '#1C1C1E',
                color: '#0A84FF',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '999px',
                padding: '5px 11px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '4px',
                fontFamily: fontStack
              }}
            >
              <span>🕒</span>
              <span>Bevuta passata</span>
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(4, 1fr)',
              backgroundColor: '#1C1C1E',
              borderRadius: '12px',
              padding: '3px',
              marginBottom: '12px',
              border: '1px solid rgba(255, 255, 255, 0.06)'
            }}
          >
            {[
              { id: 'all', label: 'Tutti' },
              { id: 'beer', label: 'Birre' },
              { id: 'cocktail', label: 'Drink' },
              { id: 'shot', label: 'Shot' }
            ].map((tab) => {
              const active = selectedCategory === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSelectedCategory(tab.id)}
                  style={{
                    padding: '7px 4px',
                    borderRadius: '9px',
                    border: 'none',
                    backgroundColor: active ? '#3A3A3C' : 'transparent',
                    color: active ? '#FFFFFF' : '#8E8E93',
                    fontSize: '13px',
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                    transition: 'all 0.18s ease',
                    fontFamily: fontStack
                  }}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, 1fr)',
              gap: '10px'
            }}
          >
            {filteredDrinks.map((drink) => (
              <button
                key={drink.id}
                type="button"
                disabled={isSaving}
                onClick={() => handleQuickLog(drink, 0)}
                style={{
                  backgroundColor: '#1C1C1E',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  borderRadius: '18px',
                  padding: '13px 14px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '11px',
                  cursor: isSaving ? 'not-allowed' : 'pointer',
                  textAlign: 'left',
                  opacity: isSaving ? 0.6 : 1,
                  transition: 'transform 0.15s ease',
                  fontFamily: fontStack
                }}
              >
                <div
                  style={{
                    width: '40px',
                    height: '40px',
                    borderRadius: '12px',
                    backgroundColor: '#2C2C2E',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '21px',
                    flexShrink: 0
                  }}
                >
                  {drink.emoji}
                </div>

                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    style={{
                      fontSize: '14px',
                      fontWeight: 600,
                      color: '#FFFFFF',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis'
                    }}
                  >
                    {drink.name}
                  </div>
                  <div
                    style={{
                      fontSize: '12px',
                      color: '#8E8E93',
                      marginTop: '2px',
                      fontVariantNumeric: 'tabular-nums'
                    }}
                  >
                    {drink.volume_ml} ml · {drink.perc_alc}%
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* ====================================================================
            FRASE DINAMICA
        ==================================================================== */}
        {currentPhrase && (
          <div
            style={{
              backgroundColor: '#1C1C1E',
              border: '1px solid rgba(255, 255, 255, 0.07)',
              borderRadius: '16px',
              padding: '13px 16px',
              marginBottom: '16px',
              textAlign: 'center',
              fontSize: '14px',
              color: '#D1D1D6',
              lineHeight: 1.4
            }}
          >
            “{currentPhrase}”
          </div>
        )}

        {/* ====================================================================
            LE 3 VARIANTI GRAFICHE BAC (A / B / C)
        ==================================================================== */}
        <BacPreviewShowcase
          bac={bac}
          soberText={soberText}
          logs={logs}
          drinks={drinks}
        />

        {/* ====================================================================
            STORICO PROPRIE BEVUTE DELLA GIORNATA (IN FONDO ALLA PAGINA)
        ==================================================================== */}
        <section style={{ marginTop: '14px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '8px',
              padding: '0 4px'
            }}
          >
            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                letterSpacing: '0.06em',
                textTransform: 'uppercase',
                color: '#8E8E93'
              }}
            >
              Storico di oggi
            </span>

            <span
              style={{
                fontSize: '12px',
                fontWeight: 600,
                color: '#8E8E93',
                fontVariantNumeric: 'tabular-nums'
              }}
            >
              {todayLogs.length}
            </span>
          </div>

          <div
            style={{
              backgroundColor: '#1C1C1E',
              borderRadius: '18px',
              border: '1px solid rgba(255, 255, 255, 0.07)',
              overflow: 'hidden'
            }}
          >
            {todayLogs.length === 0 ? (
              <div
                style={{
                  padding: '22px 16px',
                  textAlign: 'center',
                  fontSize: '13px',
                  color: '#8E8E93'
                }}
              >
                Nessuna bevuta registrata nella giornata corrente.
              </div>
            ) : (
              todayLogs.map((logItem, idx) => {
                const drinkInfo = drinks.find(
                  (d) => String(d.id) === String(logItem.drink_id)
                )
                const isLast = idx === todayLogs.length - 1
                const grams = drinkInfo ? Math.round(gramsOfAlcohol(drinkInfo)) : null

                return (
                  <div
                    key={logItem.id}
                    style={{
                      padding: '12px 14px',
                      borderBottom: isLast
                        ? 'none'
                        : '1px solid rgba(255, 255, 255, 0.07)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0 }}>
                      <div
                        style={{
                          width: '36px',
                          height: '36px',
                          borderRadius: '10px',
                          backgroundColor: '#2C2C2E',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: '18px',
                          flexShrink: 0
                        }}
                      >
                        {drinkInfo?.emoji || '🍹'}
                      </div>

                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: '14px',
                            fontWeight: 600,
                            color: '#FFFFFF',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}
                        >
                          {drinkInfo?.name || 'Bevuta'}
                        </div>
                        <div
                          style={{
                            fontSize: '12px',
                            color: '#8E8E93',
                            marginTop: '1px',
                            fontVariantNumeric: 'tabular-nums'
                          }}
                        >
                          {formatHourMinute(logItem.created_at)}
                          {drinkInfo ? ` · ${drinkInfo.volume_ml} ml` : ''}
                          {grams !== null ? ` · ${grams} g` : ''}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => handleDeleteLog(logItem.id)}
                      aria-label="Rimuovi bevuta"
                      style={{
                        flexShrink: 0,
                        backgroundColor: 'rgba(255, 69, 58, 0.12)',
                        color: '#FF453A',
                        border: 'none',
                        borderRadius: '9px',
                        padding: '6px 10px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: isSaving ? 'not-allowed' : 'pointer',
                        fontFamily: fontStack
                      }}
                    >
                      Rimuovi
                    </button>
                  </div>
                )
              })
            )}
          </div>
        </section>
      </div>

      {/* ======================================================================
          BOTTOM SHEET iOS PER BEVUTA PASSATA
      ====================================================================== */}
      {pastSheetOpen && (
        <div
          onClick={() => setPastSheetOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.68)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
            zIndex: 90,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '480px',
              maxHeight: '82vh',
              backgroundColor: '#1C1C1E',
              borderTopLeftRadius: '26px',
              borderTopRightRadius: '26px',
              borderTop: '1px solid rgba(255, 255, 255, 0.12)',
              padding: '10px 18px 28px',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 -20px 50px rgba(0, 0, 0, 0.8)'
            }}
          >
            <div
              style={{
                width: '36px',
                height: '5px',
                borderRadius: '999px',
                backgroundColor: 'rgba(255, 255, 255, 0.22)',
                margin: '0 auto 14px'
              }}
            />

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: '14px'
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: '19px', fontWeight: 700, letterSpacing: '-0.02em' }}>
                  Bevuta passata
                </h2>
                <p style={{ margin: '2px 0 0', fontSize: '13px', color: '#8E8E93' }}>
                  Scegli quante ore fa e tocca la bevanda
                </p>
              </div>

              <button
                type="button"
                onClick={() => setPastSheetOpen(false)}
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '50%',
                  backgroundColor: '#2C2C2E',
                  border: 'none',
                  color: '#8E8E93',
                  fontSize: '14px',
                  fontWeight: 700,
                  cursor: 'pointer'
                }}
              >
                ✕
              </button>
            </div>

            <div
              style={{
                display: 'flex',
                gap: '8px',
                overflowX: 'auto',
                paddingBottom: '12px',
                marginBottom: '12px',
                borderBottom: '1px solid rgba(255, 255, 255, 0.08)'
              }}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((h) => {
                const active = pastHoursAgo === h
                return (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setPastHoursAgo(h)}
                    style={{
                      flexShrink: 0,
                      padding: '8px 14px',
                      borderRadius: '999px',
                      border: 'none',
                      backgroundColor: active ? '#0A84FF' : '#2C2C2E',
                      color: active ? '#FFFFFF' : '#D1D1D6',
                      fontSize: '13px',
                      fontWeight: 600,
                      cursor: 'pointer',
                      fontVariantNumeric: 'tabular-nums',
                      fontFamily: fontStack
                    }}
                  >
                    {h}h fa
                  </button>
                )
              })}
            </div>

            <div
              style={{
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                paddingRight: '2px'
              }}
            >
              {drinks.map((drink) => (
                <button
                  key={drink.id}
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleQuickLog(drink, pastHoursAgo)}
                  style={{
                    backgroundColor: '#2C2C2E',
                    border: '1px solid rgba(255, 255, 255, 0.06)',
                    borderRadius: '14px',
                    padding: '12px 14px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: isSaving ? 'not-allowed' : 'pointer',
                    textAlign: 'left',
                    fontFamily: fontStack
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    <span style={{ fontSize: '22px' }}>{drink.emoji}</span>
                    <div>
                      <div style={{ fontSize: '15px', fontWeight: 600, color: '#FFFFFF' }}>
                        {drink.name}
                      </div>
                      <div style={{ fontSize: '12px', color: '#8E8E93' }}>
                        {drink.volume_ml} ml · {drink.perc_alc}%
                      </div>
                    </div>
                  </div>

                  <span
                    style={{
                      fontSize: '12px',
                      fontWeight: 600,
                      color: '#0A84FF'
                    }}
                  >
                    -{pastHoursAgo}h
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* BARRA DI NAVIGAZIONE IN BASSO */}
      <BottomNav showVacanza={true} />
    </main>
  )
}