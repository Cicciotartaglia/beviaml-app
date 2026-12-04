'use client'

import { useEffect, useMemo, useState, useCallback, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import { TABLES, getVacationTables } from '../../lib/tableNames'
import BottomNav from '../../components/BottomNav'
import styles from './home.module.css'

const HOURS_AGO_OPTIONS = [
  { label: 'Adesso', value: 0 },
  { label: '1h fa', value: 1 },
  { label: '2h fa', value: 2 },
  { label: '3h fa', value: 3 },
  { label: '4h fa', value: 4 },
  { label: '5h fa', value: 5 },
]

export default function Home() {
  const router = useRouter()

  // ==========================================================================
  // SESSIONE ATTIVA
  // ==========================================================================

  const [sessionTables, setSessionTables] = useState(null)
  const [sessionResolved, setSessionResolved] = useState(false)
  const [vacationTimezone, setVacationTimezone] = useState('Europe/Rome')

  // ==========================================================================
  // STATO DELLA PAGINA
  // ==========================================================================

  const [drinks, setDrinks] = useState([])
  const [logs, setLogs] = useState([])
  const [user, setUser] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [vacanzaAttiva, setVacanzaAttiva] = useState(false)
  const [phrases, setPhrases] = useState([])

  // ==========================================================================
  // STATI INTERAZIONE & TEMPO REALE
  // ==========================================================================

  const [hoursAgo, setHoursAgo] = useState(0)
  const [isSavingDrink, setIsSavingDrink] = useState(false)
  const [toastMessage, setToastMessage] = useState('')
  const [nowTs, setNowTs] = useState(() => Date.now())
  const toastTimerRef = useRef(null)

  function showToast(msg) {
    setToastMessage(msg)
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current)
    toastTimerRef.current = setTimeout(() => {
      setToastMessage('')
    }, 2200)
  }

  // ==========================================================================
  // TIMER LIVE (OGNI 30s)
  // ==========================================================================

  useEffect(() => {
    const interval = setInterval(() => {
      setNowTs(Date.now())
    }, 30000)

    return () => clearInterval(interval)
  }, [])

  // ==========================================================================
  // CALCOLO BAC
  // ==========================================================================

  function calculateBAC(userObj, bacDrinksList, atTime = Date.now()) {
    const K = 0.15
    const LOOKBACK_HOURS = 12
    const LOOKBACK_MS = LOOKBACK_HOURS * 60 * 60 * 1000

    const weightKg = Number(userObj.weightKg)
    const heightCm = Number(userObj.heightCm)
    const heightM = heightCm / 100
    const bmi = weightKg / (heightM * heightM)

    let r = 1.0181 - 0.01213 * bmi
    r = Math.max(0.45, Math.min(0.85, r))

    const validDrinks = bacDrinksList
      .filter((drink) => {
        const diff = atTime - drink.timestamp
        return diff >= 0 && diff <= LOOKBACK_MS
      })
      .sort((a, b) => a.timestamp - b.timestamp)

    if (validDrinks.length === 0) {
      return 0
    }

    let bac = 0
    let lastTimestamp = validDrinks[0].timestamp

    for (let i = 0; i < validDrinks.length; i++) {
      const drink = validDrinks[i]

      if (i > 0) {
        const hoursPassed = (drink.timestamp - lastTimestamp) / 3600000
        bac = Math.max(0, bac - K * hoursPassed)
      }

      const grams = drink.volumeMl * (drink.abv / 100) * 0.789
      const deltaBAC = grams / (r * weightKg)
      bac += deltaBAC
      lastTimestamp = drink.timestamp
    }

    const finalHoursPassed = (atTime - lastTimestamp) / 3600000
    bac = Math.max(0, bac - K * finalHoursPassed)

    return Math.max(0, bac)
  }

  // ==========================================================================
  // TIMEZONE & GIORNATA 08:00 -> 08:00
  // ==========================================================================

  function getZonedParts(dateInput, timeZone) {
    const d = new Date(dateInput)
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(d)

    const map = {}
    for (const p of parts) {
      map[p.type] = p.value
    }

    return {
      year: Number(map.year),
      month: Number(map.month),
      day: Number(map.day),
      hour: Number(map.hour === '24' ? '0' : map.hour),
      minute: Number(map.minute),
      second: Number(map.second),
    }
  }

  function zonedWallTimeToUtc(year, month, day, hour, minute, second, timeZone) {
    const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second)
    const zonedAtGuess = getZonedParts(utcGuess, timeZone)
    const asIfUtc = Date.UTC(
      zonedAtGuess.year,
      zonedAtGuess.month - 1,
      zonedAtGuess.day,
      zonedAtGuess.hour,
      zonedAtGuess.minute,
      zonedAtGuess.second
    )
    const offsetMs = asIfUtc - utcGuess
    return new Date(utcGuess - offsetMs)
  }

  function getDayBoundsInTimezone(dateInput, timeZone) {
    const p = getZonedParts(dateInput, timeZone)
    const baseUtc = new Date(Date.UTC(p.year, p.month - 1, p.day))
    if (p.hour < 8) {
      baseUtc.setUTCDate(baseUtc.getUTCDate() - 1)
    }

    const startYear = baseUtc.getUTCFullYear()
    const startMonth = baseUtc.getUTCMonth() + 1
    const startDay = baseUtc.getUTCDate()

    const nextUtc = new Date(Date.UTC(startYear, startMonth - 1, startDay + 1))
    const endYear = nextUtc.getUTCFullYear()
    const endMonth = nextUtc.getUTCMonth() + 1
    const endDay = nextUtc.getUTCDate()

    const start = zonedWallTimeToUtc(startYear, startMonth, startDay, 8, 0, 0, timeZone)
    const end = zonedWallTimeToUtc(endYear, endMonth, endDay, 8, 0, 0, timeZone)

    return { start, end }
  }

  // ==========================================================================
  // CONVERSIONE LOG -> FORMATO BAC
  // ==========================================================================

  function buildBACDrinksFromLogs(logsList, drinksList = drinks) {
    const result = []
    for (const log of logsList) {
      const drink = drinksList.find((d) => String(d.id) === String(log.drink_id))
      if (!drink) continue

      result.push({
        volumeMl: drink.volume_ml,
        abv: drink.perc_alc,
        timestamp: new Date(log.created_at).getTime(),
      })
    }
    return result
  }

  // ==========================================================================
  // STATO UTILIZZATO PER LE FRASI
  // ==========================================================================

  function getState(currentBac, currentNow) {
    const THREE_HOURS_MS = 3 * 60 * 60 * 1000
    let beerCount = 0
    let cocktailCount = 0

    for (const log of logs) {
      const logTime = new Date(log.created_at).getTime()
      const diff = currentNow - logTime
      if (diff < 0 || diff > THREE_HOURS_MS) continue

      const drink = drinks.find((d) => String(d.id) === String(log.drink_id))
      if (!drink) continue

      const category = drink.category?.trim().toLowerCase()
      if (category === 'beer') beerCount++
      if (category === 'cocktail') cocktailCount++
    }

    if (beerCount >= 4) return 'BIRRA'
    if (cocktailCount >= 4) return 'COCKTAIL'
    if (currentBac < 0.2) return 'SOBRIO'
    if (currentBac < 0.6) return 'MEDIO BAC'
    if (currentBac < 1.2) return 'ALTO BAC'
    return 'LEGGENDA'
  }

  // ==========================================================================
  // STATO VISIVO BAC
  // ==========================================================================

  function getBACVisualState(currentBac) {
    if (currentBac < 0.2) {
      return { label: 'SOBRIO', className: styles.statusSober }
    }
    if (currentBac < 0.6) {
      return { label: 'MEDIO', className: styles.statusMedium }
    }
    if (currentBac < 1.2) {
      return { label: 'ALTO', className: styles.statusHigh }
    }
    if (currentBac < 2) {
      return { label: 'MOLTO ALTO', className: styles.statusVeryHigh }
    }
    return { label: 'LEGGENDA', className: styles.statusLegend }
  }

  // ==========================================================================
  // FRASE
  // ==========================================================================

  const stato = useMemo(() => getState(
    user
      ? calculateBAC(
        { weightKg: user.peso_kg, heightCm: user.altezza_cm },
        buildBACDrinksFromLogs(logs, drinks),
        nowTs
      )
      : 0,
    nowTs
  ), [user, logs, drinks, nowTs])

  const fraseCorrente = useMemo(() => {
    const normalizedCategory = stato?.trim().toUpperCase()
    const matchingPhrases = phrases.filter(
      (phrase) => phrase.category?.trim().toUpperCase() === normalizedCategory
    )
    if (matchingPhrases.length === 0) return stato
    const randomIndex = Math.floor(Math.random() * matchingPhrases.length)
    return matchingPhrases[randomIndex].text || stato
  }, [stato, phrases])

  // ==========================================================================
  // RITORNO A ZERO
  // ==========================================================================

  function getSoberCountdown(currentBac) {
    if (currentBac <= 0) return 'Sobrio'
    const hours = currentBac / 0.15
    const totalMinutes = Math.ceil(hours * 60)
    const hh = Math.floor(totalMinutes / 60)
    const mm = totalMinutes % 60
    if (hh <= 0) return `${mm} min`
    return `${hh} h ${mm} min`
  }

  // ==========================================================================
  // CARICAMENTO LOG E UTENTE
  // ==========================================================================

  const loadLogs = useCallback(async (userId, tables = sessionTables) => {
    if (!tables) return []
    const { data } = await supabase
      .from(tables.drinkLogs)
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })

    const list = data || []
    setLogs(list)
    return list
  }, [sessionTables])

  const loadUser = useCallback(async (userId, tables = sessionTables) => {
    if (!tables) return null
    const { data } = await supabase
      .from(tables.users)
      .select('*')
      .eq('id', userId)
      .maybeSingle()

    setUser(data || null)
    return data || null
  }, [sessionTables])

  // ==========================================================================
  // RISOLUZIONE SESSIONE ATTIVA
  // ==========================================================================

  useEffect(() => {
    let cancelled = false

    async function resolveActiveSession() {
      const { data: config, error } = await supabase
        .from(TABLES.appConfig)
        .select('text_value')
        .eq('key', 'active_vacation_slug')
        .maybeSingle()

      if (cancelled) return

      const slug = config?.text_value?.trim()
      if (error || !slug) {
        setSessionTables(null)
        setVacanzaAttiva(false)
        setSessionResolved(true)
        router.replace('/standby')
        return
      }

      const savedSlug = localStorage.getItem('active_vacation_slug')
      if (savedSlug && savedSlug !== slug) {
        localStorage.removeItem('user_id')
        localStorage.removeItem('active_vacation_slug')
        router.replace('/')
        return
      }

      localStorage.setItem('active_vacation_slug', slug)

      const { data: vacData } = await supabase
        .from(TABLES.vacations)
        .select('timezone')
        .eq('slug', slug)
        .maybeSingle()

      if (cancelled) return

      if (vacData?.timezone) {
        setVacationTimezone(vacData.timezone)
      }

      const tables = getVacationTables(slug)
      setSessionTables(tables)
      setVacanzaAttiva(true)
      setSessionResolved(true)
    }

    resolveActiveSession()
    return () => {
      cancelled = true
    }
  }, [router])

  // ==========================================================================
  // CARICAMENTO INIZIALE + REFRESH AL RITORNO SULL'APP
  // ==========================================================================

  useEffect(() => {
    if (!sessionResolved || !sessionTables) return

    const userId = localStorage.getItem('user_id')
    if (!userId) {
      router.push('/')
      return
    }

    async function loadAll() {
      const [{ data: drinksData }, { data: phrasesData }] = await Promise.all([
        supabase.from(TABLES.drinks).select('*').eq('is_active', true),
        supabase.from(TABLES.phrases).select('*').eq('is_active', true),
      ])

      setDrinks(drinksData || [])
      setPhrases(phrasesData || [])

      const fetchedUser = await loadUser(userId, sessionTables)
      if (!fetchedUser) {
        localStorage.removeItem('user_id')
        router.replace('/')
        return
      }

      await loadLogs(userId, sessionTables)
      setNowTs(Date.now())
    }

    loadAll()

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        setNowTs(Date.now())
        loadLogs(userId, sessionTables)
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [router, sessionResolved, sessionTables, loadLogs, loadUser])

  // ==========================================================================
  // DATI DERIVATI
  // ==========================================================================

  const bacDrinks = buildBACDrinksFromLogs(logs, drinks)

  const bac = user
    ? calculateBAC(
      { weightKg: user.peso_kg, heightCm: user.altezza_cm },
      bacDrinks,
      nowTs
    )
    : 0

  const bacVisualState = getBACVisualState(bac)
  const soberText = getSoberCountdown(bac)

  const BAC_SCALE_MAX = 3
  const bacMarkerPosition = Math.min(100, Math.max(0, (bac / BAC_SCALE_MAX) * 100))

  const displayedLogs = useMemo(() => logs.slice(0, 10), [logs])

  // ==========================================================================
  // RICALCOLO PICCO GIORNALIERO (GESTISCE ANCHE DRINK RETROATTIVI E ANNULLA)
  // ==========================================================================

  async function recalculateDailyBacPeak(userId, updatedLogs, referenceDate = new Date()) {
    if (!sessionTables || !user) return

    const { start: dayStartDate, end: dayEndDate } = getDayBoundsInTimezone(
      referenceDate,
      vacationTimezone
    )
    const dayStartMs = dayStartDate.getTime()
    const dayEndMs = dayEndDate.getTime()
    const dayStartIso = dayStartDate.toISOString()

    const allBacDrinks = buildBACDrinksFromLogs(updatedLogs, drinks)

    // Calcola il picco massimo raggiunto in ogni istante rilevante della giornata
    // (subito dopo ogni bevuta della giornata + istante attuale se ricade nella stessa giornata)
    const candidateTimestamps = []

    for (const d of allBacDrinks) {
      if (d.timestamp >= dayStartMs && d.timestamp < dayEndMs) {
        candidateTimestamps.push(d.timestamp)
      }
    }

    const nowMs = Date.now()
    if (nowMs >= dayStartMs && nowMs < dayEndMs) {
      candidateTimestamps.push(nowMs)
    }

    let maxPeakBac = 0
    let maxPeakTimeMs = dayStartMs

    const userSpecs = { weightKg: user.peso_kg, heightCm: user.altezza_cm }

    for (const ts of candidateTimestamps) {
      const val = calculateBAC(userSpecs, allBacDrinks, ts)
      if (val >= maxPeakBac) {
        maxPeakBac = val
        maxPeakTimeMs = ts
      }
    }

    const { data: existingPeak } = await supabase
      .from(sessionTables.dailyBacPeaks)
      .select('*')
      .eq('user_id', userId)
      .eq('day_start', dayStartIso)
      .maybeSingle()

    if (maxPeakBac <= 0) {
      if (existingPeak) {
        await supabase
          .from(sessionTables.dailyBacPeaks)
          .delete()
          .eq('id', existingPeak.id)
      }
      return
    }

    if (!existingPeak) {
      await supabase.from(sessionTables.dailyBacPeaks).insert({
        user_id: userId,
        day_start: dayStartIso,
        peak_bac: maxPeakBac,
        peak_time: new Date(maxPeakTimeMs).toISOString(),
      })
    } else {
      await supabase
        .from(sessionTables.dailyBacPeaks)
        .update({
          peak_bac: maxPeakBac,
          peak_time: new Date(maxPeakTimeMs).toISOString(),
        })
        .eq('id', existingPeak.id)
    }
  }

  // ==========================================================================
  // INSERIMENTO BEVUTA (CON PROTEZIONE DOPPIO TAP E ORARIO RETROATTIVO)
  // ==========================================================================

  async function handleDrinkClick(drink) {
    if (!sessionTables || isSavingDrink) return

    const userId = localStorage.getItem('user_id')
    if (!userId) return

    setIsSavingDrink(true)

    try {
      const drinkTimestamp = new Date(Date.now() - hoursAgo * 3600000)

      const insertPayload = {
        user_id: userId,
        drink_id: drink.id,
      }

      if (hoursAgo > 0) {
        insertPayload.created_at = drinkTimestamp.toISOString()
      }

      const { error } = await supabase
        .from(sessionTables.drinkLogs)
        .insert(insertPayload)

      if (error) {
        showToast('Errore salvataggio, riprova')
        return
      }

      if (navigator.vibrate) {
        navigator.vibrate(35)
      }

      const labelTime = hoursAgo > 0 ? ` (${hoursAgo}h fa)` : ''
      showToast(`${drink.name} aggiunta${labelTime} ✓`)
      setHoursAgo(0)

      const updatedLogs = await loadLogs(userId, sessionTables)
      setNowTs(Date.now())
      await recalculateDailyBacPeak(userId, updatedLogs, drinkTimestamp)
    } finally {
      setIsSavingDrink(false)
    }
  }

  // ==========================================================================
  // ANNULLA ULTIMA BEVUTA (CON RICALCOLO PICCO BAC)
  // ==========================================================================

  async function handleUndo() {
    if (!sessionTables || logs.length === 0 || isSavingDrink) return

    setIsSavingDrink(true)

    try {
      const deletedLog = logs[0]
      const deletedDate = new Date(deletedLog.created_at)

      await supabase
        .from(sessionTables.drinkLogs)
        .delete()
        .eq('id', deletedLog.id)

      const userId = localStorage.getItem('user_id')
      const updatedLogs = await loadLogs(userId, sessionTables)
      setNowTs(Date.now())
      await recalculateDailyBacPeak(userId, updatedLogs, deletedDate)
      showToast('Ultima bevuta annullata')
    } finally {
      setIsSavingDrink(false)
    }
  }

  // ==========================================================================
  // CAMBIO UTENTE
  // ==========================================================================

  function handleSwitchUser() {
    const confirmed = window.confirm(
      'Non cambiare utente se non necessario.\n\nSei sicuro di voler continuare?'
    )
    if (!confirmed) return

    localStorage.removeItem('user_id')
    localStorage.removeItem('active_vacation_slug')
    setMenuOpen(false)
    router.push('/')
  }

  // ==========================================================================
  // ATTESA SESSIONE
  // ==========================================================================

  if (!sessionResolved || !sessionTables) {
    return null
  }

  // ==========================================================================
  // INTERFACCIA
  // ==========================================================================

  return (
    <main className={styles.page} style={{ paddingBottom: '82px' }}>
      {/* TOAST FEEDBACK */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            top: '16px',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 100,
            backgroundColor: '#1f1f1f',
            color: '#fff',
            border: '1px solid #3a3a3a',
            borderRadius: '999px',
            padding: '0.5rem 1rem',
            fontSize: '0.85rem',
            fontWeight: 600,
            boxShadow: '0 8px 24px rgba(0,0,0,0.6)',
            whiteSpace: 'nowrap',
          }}
        >
          {toastMessage}
        </div>
      )}

      {/* ================================================================
          HEADER
          ================================================================ */}
      <header className={styles.header}>
        <button
          className={styles.menuButton}
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label="Apri menu"
        >
          ☰
        </button>

        {menuOpen && (
          <div className={styles.menuDropdown}>
            <div className={styles.menuNickname}>
              {user ? user.nickname : 'Utente'}
            </div>

            <div className={styles.menuWarning}>
              Non cambiare utente se non necessario
            </div>

            <button onClick={handleSwitchUser}>
              Cambia utente
            </button>

            <button onClick={() => router.push('/vacanze')}>
              Vecchie vacanze
            </button>

            <button onClick={() => router.push('/admin')}>
              Admin
            </button>
          </div>
        )}
      </header>

      {/* ================================================================
          FRASE
          ================================================================ */}
      <section className={styles.phraseSection}>
        <h1 className={styles.phrase}>{fraseCorrente}</h1>
        <div className={styles.phraseAccent} />
      </section>

      {/* ================================================================
          BAC
          ================================================================ */}
      <section className={styles.bacCard}>
        <div className={styles.bacHeader}>
          <div>
            <div className={styles.bacLabel}>BAC ATTUALE</div>
            <div className={styles.bacValue}>{bac.toFixed(2)}</div>
            <div className={`${styles.bacStatus} ${bacVisualState.className}`}>
              <span className={styles.statusDot} />
              {bacVisualState.label}
            </div>
          </div>

          <div className={styles.soberBox}>
            <span className={styles.soberIcon}>◷</span>
            <div>
              <div className={styles.soberLabel}>Ritorno a zero tra</div>
              <div className={styles.soberValue}>{soberText}</div>
            </div>
          </div>
        </div>

        <div className={styles.scaleWrapper}>
          <div className={styles.scale}>
            <div className={styles.scaleGradient} />
            <div
              className={styles.scaleMarker}
              style={{ left: `${bacMarkerPosition}%` }}
            />
          </div>

          <div className={styles.scaleLabels}>
            <span>0</span>
            <span>0,5</span>
            <span>1,0</span>
            <span>1,5</span>
            <span>2,0</span>
            <span>2,5</span>
            <span>3,0+</span>
          </div>
        </div>
      </section>

      {/* ================================================================
          DRINK + SELETTORE ORARIO
          ================================================================ */}
      <section className={styles.drinksSection}>
        <h2 className={styles.sectionTitle}>Aggiungi una bevuta</h2>

        {/* SELETTORE QUANDO HAI BEVUTO */}
        <div
          style={{
            display: 'flex',
            gap: '0.4rem',
            overflowX: 'auto',
            marginBottom: '0.85rem',
            paddingBottom: '2px',
          }}
        >
          {HOURS_AGO_OPTIONS.map((opt) => {
            const active = hoursAgo === opt.value
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setHoursAgo(opt.value)}
                style={{
                  flex: '1 0 auto',
                  padding: '0.45rem 0.65rem',
                  borderRadius: '999px',
                  border: active ? '1px solid #fff' : '1px solid #2c2c2c',
                  backgroundColor: active ? '#fff' : '#141414',
                  color: active ? '#000' : '#aaa',
                  fontSize: '0.78rem',
                  fontWeight: active ? 700 : 500,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {opt.label}
              </button>
            )
          })}
        </div>

        <div className={styles.grid}>
          {drinks.map((drink) => (
            <button
              key={drink.id}
              className={styles.drinkButton}
              disabled={isSavingDrink}
              style={{ opacity: isSavingDrink ? 0.6 : 1 }}
              onClick={() => handleDrinkClick(drink)}
            >
              <span className={styles.drinkEmoji}>{drink.emoji}</span>
              <span className={styles.drinkName}>{drink.name}</span>
              <span className={styles.drinkDetails}>{drink.perc_alc}%</span>
            </button>
          ))}
        </div>

        <button
          className={styles.undoButton}
          disabled={isSavingDrink || logs.length === 0}
          style={{ opacity: isSavingDrink || logs.length === 0 ? 0.5 : 1 }}
          onClick={handleUndo}
        >
          ↶
          <span>Annulla ultima bevuta</span>
        </button>
      </section>

      {/* ================================================================
          ULTIME BEVUTE
          ================================================================ */}
      <section className={styles.logsSection}>
        <h2 className={styles.sectionTitle}>Ultime bevute</h2>

        <div className={styles.logsList}>
          {displayedLogs.map((log) => {
            const drink = drinks.find((d) => String(d.id) === String(log.drink_id))
            return (
              <div key={log.id} className={styles.logRow}>
                <div className={styles.logDrink}>
                  <span className={styles.logEmoji}>{drink?.emoji}</span>
                  <span>{drink?.name}</span>
                </div>

                <span className={styles.logTime}>
                  {new Date(log.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            )
          })}

          {displayedLogs.length === 0 && (
            <div className={styles.emptyLogs}>Nessuna bevuta registrata</div>
          )}
        </div>
      </section>

      {/* ================================================================
          BARRA DI NAVIGAZIONE INFERIORE
          ================================================================ */}
      <BottomNav showVacanza={vacanzaAttiva} />
    </main>
  )
}