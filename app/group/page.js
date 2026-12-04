'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import BottomNav from '../../components/BottomNav'
import { TABLES, getVacationTables } from '../../lib/tableNames'

const PLAYER_PALETTE = [
    '#38BDF8',
    '#F59E0B',
    '#FB7185',
    '#34D399',
    '#A78BFA',
    '#FBBF24',
    '#22D3EE',
    '#F472B6'
]

export default function GruppoPage() {
    const router = useRouter()

    const fontDisplay =
        '"Space Grotesk", "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
    const fontMono =
        '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, monospace'

    // ==========================================================================
    // STATO SESSIONE & DATI
    // ==========================================================================

    const [sessionTables, setSessionTables] = useState(null)
    const [vacationTitle, setVacationTitle] = useState('')
    const [vacationTimezone, setVacationTimezone] = useState('Europe/Rome')
    const [ready, setReady] = useState(false)

    const [users, setUsers] = useState([])
    const [drinks, setDrinks] = useState([])
    const [allLogs, setAllLogs] = useState([])
    const [dailyPeaks, setDailyPeaks] = useState([])

    // Controlli UI mantenendo la stessa struttura
    const [rankingTab, setRankingTab] = useState('alcohol') // 'alcohol' | 'peak'
    const [showAllRanking, setShowAllRanking] = useState(false)
    const [selectedUserFilter, setSelectedUserFilter] = useState('all')

    // ==========================================================================
    // 1. CARICAMENTO SESSIONE ATTIVA E DATI GRUPPO
    // ==========================================================================

    useEffect(() => {
        let cancelled = false

        async function initGroup() {
            try {
                const storedUserId = localStorage.getItem('user_id')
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

                const tables = getVacationTables(activeSlug)
                setSessionTables(tables)

                const [
                    { data: vacMeta },
                    { data: usersData },
                    { data: drinksData },
                    { data: logsData },
                    { data: peaksData }
                ] = await Promise.all([
                    supabase
                        .from('vacations')
                        .select('title, timezone')
                        .eq('slug', activeSlug)
                        .maybeSingle(),
                    supabase
                        .from(tables.users)
                        .select('*')
                        .order('id', { ascending: true }),
                    supabase
                        .from(TABLES.drinks)
                        .select('*')
                        .order('id', { ascending: true }),
                    supabase
                        .from(tables.drinkLogs)
                        .select('*')
                        .order('created_at', { ascending: false }),
                    supabase
                        .from(tables.dailyBacPeaks)
                        .select('*')
                ])

                if (cancelled) return

                if (vacMeta?.title) setVacationTitle(vacMeta.title)
                if (vacMeta?.timezone) setVacationTimezone(vacMeta.timezone)

                setUsers(usersData || [])
                setDrinks(drinksData || [])
                setAllLogs(logsData || [])
                setDailyPeaks(peaksData || [])
                setReady(true)
            } catch (err) {
                console.error('Errore caricamento Gruppo:', err)
                if (!cancelled) router.replace('/')
            }
        }

        initGroup()
        return () => {
            cancelled = true
        }
    }, [router])

    // ==========================================================================
    // 2. FUNZIONI DI CALCOLO (GIORNATA 08:00 -> 08:00, ALCOL, LITRI, BAC)
    // ==========================================================================

    function getAlcoholDayStart(referenceDate = new Date()) {
        const start = new Date(referenceDate)
        start.setHours(8, 0, 0, 0)
        if (referenceDate.getHours() < 8) {
            start.setDate(start.getDate() - 1)
        }
        return start
    }

    function gramsOfAlcohol(drink) {
        if (!drink) return 0
        return (
            Number(drink.volume_ml || 0) *
            (Number(drink.perc_alc || 0) / 100) *
            0.789
        )
    }

    function getWidmarkFactor(userObj) {
        const weight = Number(userObj?.peso_kg) || 70
        const height = Number(userObj?.altezza_cm) || 175
        const bmi = weight / Math.pow(height / 100, 2)
        return Math.max(0.55, Math.min(0.75, 0.78 - 0.004 * bmi))
    }

    function computeUserTodayPeakBac(userObj, userTodayLogs, drinkMap, dayStart) {
        const sorted = [...userTodayLogs].sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        )
        const weight = Number(userObj?.peso_kg) || 70
        const r = getWidmarkFactor(userObj)
        const beta = 0.15

        let runningBac = 0
        let lastTime = null
        let peak = 0

        for (const log of sorted) {
            const logTime = new Date(log.created_at).getTime()
            const drink = drinkMap.get(String(log.drink_id))
            if (!drink) continue

            if (lastTime !== null) {
                const elapsedHours = Math.max(0, (logTime - lastTime) / (1000 * 60 * 60))
                runningBac = Math.max(0, runningBac - beta * elapsedHours)
            }

            runningBac += gramsOfAlcohol(drink) / (weight * r)
            lastTime = logTime
            if (runningBac > peak) peak = runningBac
        }

        const dbPeakRow = dailyPeaks.find(
            (p) =>
                String(p.user_id) === String(userObj.id) &&
                new Date(p.day_start).getTime() === dayStart.getTime()
        )
        const dbPeakVal = Number(dbPeakRow?.peak_bac || 0)
        const computedPeak = Math.round(peak * 100) / 100
        return Math.max(computedPeak, dbPeakVal)
    }

    // ==========================================================================
    // 3. AGGREGAZIONI GIORNALIERE
    // ==========================================================================

    const computedData = useMemo(() => {
        const now = new Date()
        const dayStart = getAlcoholDayStart(now)
        const nextDayStart = new Date(dayStart)
        nextDayStart.setDate(nextDayStart.getDate() + 1)

        const drinkMap = new Map()
        for (const d of drinks) {
            drinkMap.set(String(d.id), d)
        }

        const todayLogs = allLogs
            .filter((l) => {
                const t = new Date(l.created_at).getTime()
                return t >= dayStart.getTime() && t < nextDayStart.getTime()
            })
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

        // Riepilogo prima riga: Litri di birra, numero cocktail, numero shot
        let beerMlTotal = 0
        let cocktailCount = 0
        let shotCount = 0

        for (const log of todayLogs) {
            const drink = drinkMap.get(String(log.drink_id))
            if (!drink) continue
            if (drink.category === 'beer') {
                beerMlTotal += Number(drink.volume_ml || 0)
            } else if (drink.category === 'cocktail') {
                cocktailCount += 1
            } else if (drink.category === 'shot') {
                shotCount += 1
            }
        }

        const beerLiters = beerMlTotal / 1000

        // Metriche per ogni utente del gruppo
        const userStats = users.map((u, idx) => {
            const uLogs = todayLogs.filter((l) => String(l.user_id) === String(u.id))
            let alcoholGrams = 0
            let uBeerCount = 0
            let uCocktailCount = 0
            let uShotCount = 0
            let uBeerMl = 0

            for (const l of uLogs) {
                const d = drinkMap.get(String(l.drink_id))
                if (!d) continue
                alcoholGrams += gramsOfAlcohol(d)
                if (d.category === 'beer') {
                    uBeerCount += 1
                    uBeerMl += Number(d.volume_ml || 0)
                } else if (d.category === 'cocktail') {
                    uCocktailCount += 1
                } else if (d.category === 'shot') {
                    uShotCount += 1
                }
            }

            const peakBac = computeUserTodayPeakBac(u, uLogs, drinkMap, dayStart)

            return {
                id: u.id,
                nickname: u.nickname || 'Giocatore',
                color: PLAYER_PALETTE[idx % PLAYER_PALETTE.length],
                alcoholGrams: Math.round(alcoholGrams),
                peakBac: Number(peakBac.toFixed(2)),
                beerCount: uBeerCount,
                cocktailCount: uCocktailCount,
                shotCount: uShotCount,
                beerLiters: uBeerMl / 1000
            }
        })

        // Classifica ordinata in base al tab attivo ('alcohol' oppure 'peak')
        const sortedRanking = [...userStats].sort((a, b) => {
            if (rankingTab === 'peak') {
                return b.peakBac - a.peakBac || b.alcoholGrams - a.alcoholGrams
            }
            return b.alcoholGrams - a.alcoholGrams || b.peakBac - a.peakBac
        })

        // "Il dispiacere": chi ha bevuto di meno nella giornata
        const displeasure =
            userStats.length > 1
                ? [...userStats].sort((a, b) => a.alcoholGrams - b.alcoholGrams)[0]
                : null

        // Premi giornalieri: Re della birra & Macchina da cocktail
        const beerKing = [...userStats].sort((a, b) => b.beerLiters - a.beerLiters)[0]
        const cocktailMachine = [...userStats].sort(
            (a, b) => b.cocktailCount - a.cocktailCount
        )[0]

        // Serie temporale grafico "La gara di oggi" (alcol cumulativo in grammi)
        const ascLogs = [...todayLogs].sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        )
        const endTimeMs = Math.max(
            Date.now(),
            ascLogs.length > 0
                ? new Date(ascLogs[ascLogs.length - 1].created_at).getTime()
                : Date.now()
        )
        const startTimeMs =
            ascLogs.length > 0
                ? Math.min(dayStart.getTime(), new Date(ascLogs[0].created_at).getTime())
                : now.getTime() - 2 * 3600 * 1000

        const cumulativeByUser = new Map()
        for (const u of userStats) {
            cumulativeByUser.set(String(u.id), 0)
        }

        const pointsByUser = new Map()
        for (const u of userStats) {
            pointsByUser.set(String(u.id), [
                { time: startTimeMs, grams: 0 }
            ])
        }

        for (const l of ascLogs) {
            const uid = String(l.user_id)
            const d = drinkMap.get(String(l.drink_id))
            if (!d || !pointsByUser.has(uid)) continue

            const t = new Date(l.created_at).getTime()
            const nextGrams = (cumulativeByUser.get(uid) || 0) + gramsOfAlcohol(d)
            cumulativeByUser.set(uid, nextGrams)

            const series = pointsByUser.get(uid)
            const prevPt = series[series.length - 1]
            if (prevPt && prevPt.time === t) {
                prevPt.grams = nextGrams
            } else {
                if (prevPt) {
                    series.push({ time: t, grams: prevPt.grams })
                }
                series.push({ time: t, grams: nextGrams })
            }
        }

        for (const u of userStats) {
            const series = pointsByUser.get(String(u.id))
            const lastPt = series[series.length - 1]
            if (lastPt && lastPt.time < endTimeMs) {
                series.push({ time: endTimeMs, grams: lastPt.grams })
            }
        }

        const maxGramsChart = Math.max(
            25,
            ...Array.from(cumulativeByUser.values()).map((g) => Math.ceil((g + 5) / 25) * 25)
        )

        return {
            todayLogs,
            drinkMap,
            beerLiters,
            cocktailCount,
            shotCount,
            userStats,
            sortedRanking,
            displeasure,
            beerKing,
            cocktailMachine,
            pointsByUser,
            startTimeMs,
            endTimeMs,
            maxGramsChart
        }
    }, [users, drinks, allLogs, dailyPeaks, rankingTab])

    // ==========================================================================
    // FORMATTATORI DATA / ORA
    // ==========================================================================

    const dayLabel = useMemo(() => {
        return new Date()
            .toLocaleDateString('it-IT', {
                weekday: 'long',
                day: 'numeric',
                timeZone: vacationTimezone
            })
            .toUpperCase()
    }, [vacationTimezone])

    function formatHourMinute(isoOrMs) {
        return new Date(isoOrMs).toLocaleTimeString('it-IT', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: vacationTimezone
        })
    }

    function formatLiters(liters) {
        if (!liters || liters <= 0) return '0.0 L'
        const fixed = liters.toFixed(2)
        return `${fixed.endsWith('0') ? liters.toFixed(1) : fixed} L`
    }

    if (!ready) {
        return (
            <main
                style={{
                    minHeight: '100vh',
                    backgroundColor: '#07080B',
                    color: '#94A3B8',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: fontMono,
                    fontSize: '13px',
                    letterSpacing: '0.08em'
                }}
            >
                CARICAMENTO TELEMETRIA GRUPPO...
            </main>
        )
    }

    const visibleRanking = showAllRanking
        ? computedData.sortedRanking
        : computedData.sortedRanking.slice(0, 3)

    const filteredChronology = computedData.todayLogs.filter(
        (l) =>
            selectedUserFilter === 'all' ||
            String(l.user_id) === String(selectedUserFilter)
    )

    const userMap = new Map()
    for (const u of users) userMap.set(String(u.id), u)

    // Dimensioni SVG grafico
    const svgW = 540
    const svgH = 210
    const padL = 42
    const padR = 16
    const padT = 16
    const padB = 28
    const plotW = svgW - padL - padR
    const plotH = svgH - padT - padB
    const timeSpan = Math.max(1, computedData.endTimeMs - computedData.startTimeMs)

    function toX(ms) {
        return padL + ((ms - computedData.startTimeMs) / timeSpan) * plotW
    }

    function toY(grams) {
        return (
            padT +
            plotH -
            (Math.min(grams, computedData.maxGramsChart) / computedData.maxGramsChart) *
            plotH
        )
    }

    const yTicks = [0, 0.33, 0.66, 1].map((ratio) =>
        Math.round(computedData.maxGramsChart * ratio)
    )

    return (
        <main
            style={{
                minHeight: '100vh',
                backgroundColor: '#07080B',
                color: '#F8FAFC',
                padding: '22px 16px 104px',
                fontFamily: fontDisplay,
                backgroundImage:
                    'radial-gradient(circle at 85% 0%, rgba(245, 158, 11, 0.08), transparent 42%), radial-gradient(circle at 12% 18%, rgba(56, 189, 248, 0.07), transparent 38%)'
            }}
        >
            <div style={{ maxWidth: '580px', margin: '0 auto' }}>
                {/* ====================================================================
            HEADER GRUPPO
        ==================================================================== */}
                <header
                    style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: '12px',
                        marginBottom: '18px'
                    }}
                >
                    <div>
                        <div
                            style={{
                                fontFamily: fontMono,
                                fontSize: '11px',
                                letterSpacing: '0.14em',
                                textTransform: 'uppercase',
                                color: '#F59E0B'
                            }}
                        >
                            RIEPILOGO GIORNALIERO {vacationTitle ? `· ${vacationTitle}` : ''}
                        </div>
                        <h1
                            style={{
                                margin: '4px 0 0',
                                fontSize: '34px',
                                fontWeight: 700,
                                letterSpacing: '-0.035em',
                                lineHeight: 1.05,
                                color: '#F8FAFC'
                            }}
                        >
                            Gruppo
                        </h1>
                        <div
                            style={{
                                marginTop: '6px',
                                fontFamily: fontMono,
                                fontSize: '12px',
                                letterSpacing: '0.1em',
                                color: '#64748B'
                            }}
                        >
                            {dayLabel}
                        </div>
                    </div>

                    <button
                        type="button"
                        onClick={() => router.push('/home')}
                        aria-label="Torna alla Home"
                        style={{
                            width: '42px',
                            height: '42px',
                            borderRadius: '12px',
                            backgroundColor: '#0E1117',
                            border: '1px solid rgba(148, 163, 184, 0.18)',
                            color: '#F8FAFC',
                            fontSize: '18px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            flexShrink: 0
                        }}
                    >
                        ←
                    </button>
                </header>

                {/* ====================================================================
            1. PRIMA RIGA: LITRI DI BIRRA · DRINK · SHOT
        ==================================================================== */}
                <section
                    style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(3, 1fr)',
                        backgroundColor: '#0E1117',
                        border: '1px solid rgba(148, 163, 184, 0.14)',
                        borderRadius: '16px',
                        overflow: 'hidden',
                        marginBottom: '26px'
                    }}
                >
                    {/* LITRI DI BIRRA */}
                    <div
                        style={{
                            padding: '16px 12px',
                            textAlign: 'center',
                            borderRight: '1px solid rgba(148, 163, 184, 0.12)',
                            borderTop: '3px solid #F59E0B'
                        }}
                    >
                        <div style={{ fontSize: '20px', lineHeight: 1 }}>🍺</div>
                        <div
                            style={{
                                marginTop: '8px',
                                fontFamily: fontMono,
                                fontSize: '21px',
                                fontWeight: 700,
                                color: '#F59E0B',
                                fontVariantNumeric: 'tabular-nums'
                            }}
                        >
                            {formatLiters(computedData.beerLiters)}
                        </div>
                        <div
                            style={{
                                marginTop: '3px',
                                fontSize: '11px',
                                letterSpacing: '0.06em',
                                textTransform: 'uppercase',
                                color: '#94A3B8'
                            }}
                        >
                            Litri birra
                        </div>
                    </div>

                    {/* DRINK */}
                    <div
                        style={{
                            padding: '16px 12px',
                            textAlign: 'center',
                            borderRight: '1px solid rgba(148, 163, 184, 0.12)',
                            borderTop: '3px solid #38BDF8'
                        }}
                    >
                        <div style={{ fontSize: '20px', lineHeight: 1 }}>🍹</div>
                        <div
                            style={{
                                marginTop: '8px',
                                fontFamily: fontMono,
                                fontSize: '21px',
                                fontWeight: 700,
                                color: '#F8FAFC',
                                fontVariantNumeric: 'tabular-nums'
                            }}
                        >
                            {computedData.cocktailCount}
                        </div>
                        <div
                            style={{
                                marginTop: '3px',
                                fontSize: '11px',
                                letterSpacing: '0.06em',
                                textTransform: 'uppercase',
                                color: '#94A3B8'
                            }}
                        >
                            Drink
                        </div>
                    </div>

                    {/* SHOT */}
                    <div
                        style={{
                            padding: '16px 12px',
                            textAlign: 'center',
                            borderTop: '3px solid #FB7185'
                        }}
                    >
                        <div style={{ fontSize: '20px', lineHeight: 1 }}>🥃</div>
                        <div
                            style={{
                                marginTop: '8px',
                                fontFamily: fontMono,
                                fontSize: '21px',
                                fontWeight: 700,
                                color: '#F8FAFC',
                                fontVariantNumeric: 'tabular-nums'
                            }}
                        >
                            {computedData.shotCount}
                        </div>
                        <div
                            style={{
                                marginTop: '3px',
                                fontSize: '11px',
                                letterSpacing: '0.06em',
                                textTransform: 'uppercase',
                                color: '#94A3B8'
                            }}
                        >
                            Shot
                        </div>
                    </div>
                </section>

                {/* ====================================================================
            2. CLASSIFICA (ALCOL / PICCO BAC + DISPIACERE)
        ==================================================================== */}
                <section style={{ marginBottom: '28px' }}>
                    <div
                        style={{
                            fontFamily: fontMono,
                            fontSize: '11px',
                            letterSpacing: '0.14em',
                            textTransform: 'uppercase',
                            color: '#64748B'
                        }}
                    >
                        COMPETIZIONE
                    </div>
                    <h2
                        style={{
                            margin: '3px 0 12px',
                            fontSize: '24px',
                            fontWeight: 700,
                            letterSpacing: '-0.025em',
                            color: '#F8FAFC'
                        }}
                    >
                        Classifica
                    </h2>

                    {/* SWITCH ALCOL / PICCO BAC */}
                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: '1fr 1fr',
                            gap: '6px',
                            backgroundColor: '#0E1117',
                            border: '1px solid rgba(148, 163, 184, 0.14)',
                            borderRadius: '12px',
                            padding: '4px',
                            marginBottom: '12px'
                        }}
                    >
                        <button
                            type="button"
                            onClick={() => setRankingTab('alcohol')}
                            style={{
                                padding: '9px 10px',
                                borderRadius: '9px',
                                border:
                                    rankingTab === 'alcohol'
                                        ? '1px solid rgba(245, 158, 11, 0.45)'
                                        : '1px solid transparent',
                                backgroundColor:
                                    rankingTab === 'alcohol'
                                        ? 'rgba(245, 158, 11, 0.14)'
                                        : 'transparent',
                                color: rankingTab === 'alcohol' ? '#FBBF24' : '#94A3B8',
                                fontFamily: fontDisplay,
                                fontSize: '13px',
                                fontWeight: 600,
                                cursor: 'pointer'
                            }}
                        >
                            Alcol
                        </button>

                        <button
                            type="button"
                            onClick={() => setRankingTab('peak')}
                            style={{
                                padding: '9px 10px',
                                borderRadius: '9px',
                                border:
                                    rankingTab === 'peak'
                                        ? '1px solid rgba(56, 189, 248, 0.45)'
                                        : '1px solid transparent',
                                backgroundColor:
                                    rankingTab === 'peak'
                                        ? 'rgba(56, 189, 248, 0.14)'
                                        : 'transparent',
                                color: rankingTab === 'peak' ? '#38BDF8' : '#94A3B8',
                                fontFamily: fontDisplay,
                                fontSize: '13px',
                                fontWeight: 600,
                                cursor: 'pointer'
                            }}
                        >
                            Picco BAC
                        </button>
                    </div>

                    {/* RIGHE CLASSIFICA */}
                    <div
                        style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '8px'
                        }}
                    >
                        {visibleRanking.map((row, idx) => {
                            const rank = idx + 1
                            const badgeColor =
                                rank === 1
                                    ? '#F59E0B'
                                    : rank === 2
                                        ? '#CBD5E1'
                                        : rank === 3
                                            ? '#D97706'
                                            : '#475569'

                            const valueText =
                                rankingTab === 'peak'
                                    ? `${row.peakBac.toFixed(2)} g/L`
                                    : `${row.alcoholGrams} g`

                            return (
                                <div
                                    key={row.id}
                                    style={{
                                        backgroundColor: '#0E1117',
                                        border:
                                            rank === 1
                                                ? '1px solid rgba(245, 158, 11, 0.35)'
                                                : '1px solid rgba(148, 163, 184, 0.12)',
                                        borderLeft: `4px solid ${row.color}`,
                                        borderRadius: '14px',
                                        padding: '13px 16px',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '12px'
                                    }}
                                >
                                    <div
                                        style={{
                                            display: 'flex',
                                            alignItems: 'center',
                                            gap: '12px',
                                            minWidth: 0
                                        }}
                                    >
                                        <span
                                            style={{
                                                fontFamily: fontMono,
                                                fontSize: '13px',
                                                fontWeight: 700,
                                                color: badgeColor,
                                                minWidth: '24px'
                                            }}
                                        >
                                            #{rank}
                                        </span>

                                        <div style={{ minWidth: 0 }}>
                                            <div
                                                style={{
                                                    fontSize: '16px',
                                                    fontWeight: 700,
                                                    color: '#F8FAFC',
                                                    whiteSpace: 'nowrap',
                                                    overflow: 'hidden',
                                                    textOverflow: 'ellipsis'
                                                }}
                                            >
                                                {row.nickname}
                                            </div>
                                            <div
                                                style={{
                                                    marginTop: '3px',
                                                    fontFamily: fontMono,
                                                    fontSize: '11px',
                                                    color: '#94A3B8',
                                                    display: 'flex',
                                                    gap: '10px',
                                                    flexWrap: 'wrap'
                                                }}
                                            >
                                                {row.beerCount > 0 && <span>🍺 {row.beerCount}</span>}
                                                {row.cocktailCount > 0 && <span>🍹 {row.cocktailCount}</span>}
                                                {row.shotCount > 0 && <span>🥃 {row.shotCount}</span>}
                                                {row.beerCount === 0 &&
                                                    row.cocktailCount === 0 &&
                                                    row.shotCount === 0 && <span>0 bevute</span>}
                                            </div>
                                        </div>
                                    </div>

                                    <div
                                        style={{
                                            fontFamily: fontMono,
                                            fontSize: '20px',
                                            fontWeight: 700,
                                            color:
                                                rankingTab === 'peak' ? '#38BDF8' : '#F8FAFC',
                                            fontVariantNumeric: 'tabular-nums',
                                            flexShrink: 0
                                        }}
                                    >
                                        {valueText}
                                    </div>
                                </div>
                            )
                        })}
                    </div>

                    {/* IL DISPIACERE */}
                    {computedData.displeasure && (
                        <div
                            style={{
                                marginTop: '10px',
                                backgroundColor: 'rgba(15, 23, 42, 0.72)',
                                border: '1px dashed rgba(148, 163, 184, 0.24)',
                                borderRadius: '14px',
                                padding: '12px 16px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '12px'
                            }}
                        >
                            <div>
                                <div
                                    style={{
                                        fontFamily: fontMono,
                                        fontSize: '10px',
                                        letterSpacing: '0.14em',
                                        textTransform: 'uppercase',
                                        color: '#64748B'
                                    }}
                                >
                                    IL DISPIACERE
                                </div>
                                <div
                                    style={{
                                        marginTop: '2px',
                                        fontSize: '15px',
                                        fontWeight: 600,
                                        color: '#CBD5E1'
                                    }}
                                >
                                    {computedData.displeasure.nickname}
                                </div>
                            </div>

                            <div
                                style={{
                                    fontFamily: fontMono,
                                    fontSize: '15px',
                                    fontWeight: 700,
                                    color: '#64748B',
                                    fontVariantNumeric: 'tabular-nums'
                                }}
                            >
                                {rankingTab === 'peak'
                                    ? `${computedData.displeasure.peakBac.toFixed(2)} g/L`
                                    : `${computedData.displeasure.alcoholGrams} g`}
                            </div>
                        </div>
                    )}

                    {/* VEDI CLASSIFICA COMPLETA */}
                    {computedData.sortedRanking.length > 3 && (
                        <button
                            type="button"
                            onClick={() => setShowAllRanking((prev) => !prev)}
                            style={{
                                width: '100%',
                                marginTop: '10px',
                                padding: '11px',
                                borderRadius: '12px',
                                backgroundColor: '#0E1117',
                                border: '1px solid rgba(148, 163, 184, 0.16)',
                                color: '#CBD5E1',
                                fontFamily: fontMono,
                                fontSize: '12px',
                                letterSpacing: '0.06em',
                                cursor: 'pointer'
                            }}
                        >
                            {showAllRanking
                                ? 'Nascondi classifica completa'
                                : 'Vedi classifica completa'}
                        </button>
                    )}
                </section>

                {/* ====================================================================
            3. GRAFICO: LA GARA DI OGGI
        ==================================================================== */}
                <section style={{ marginBottom: '28px' }}>
                    <div
                        style={{
                            fontFamily: fontMono,
                            fontSize: '11px',
                            letterSpacing: '0.14em',
                            textTransform: 'uppercase',
                            color: '#64748B'
                        }}
                    >
                        ANDAMENTO
                    </div>
                    <h2
                        style={{
                            margin: '3px 0 12px',
                            fontSize: '24px',
                            fontWeight: 700,
                            letterSpacing: '-0.025em',
                            color: '#F8FAFC'
                        }}
                    >
                        La gara di oggi
                    </h2>

                    <div
                        style={{
                            backgroundColor: '#0E1117',
                            border: '1px solid rgba(148, 163, 184, 0.14)',
                            borderRadius: '16px',
                            padding: '14px 12px 12px'
                        }}
                    >
                        <svg
                            viewBox={`0 0 ${svgW} ${svgH}`}
                            style={{ width: '100%', height: 'auto', display: 'block' }}
                        >
                            {/* Griglia orizzontale ed etichette Y */}
                            {yTicks.map((tickVal) => {
                                const yPos = toY(tickVal)
                                return (
                                    <g key={tickVal}>
                                        <line
                                            x1={padL}
                                            y1={yPos}
                                            x2={svgW - padR}
                                            y2={yPos}
                                            stroke="rgba(148, 163, 184, 0.12)"
                                            strokeDasharray="3 3"
                                        />
                                        <text
                                            x={padL - 8}
                                            y={yPos + 4}
                                            textAnchor="end"
                                            fill="#64748B"
                                            fontSize="10"
                                            fontFamily={fontMono}
                                        >
                                            {tickVal}g
                                        </text>
                                    </g>
                                )
                            })}

                            {/* Linee partecipanti */}
                            {computedData.userStats.map((u) => {
                                const pts = computedData.pointsByUser.get(String(u.id)) || []
                                if (pts.length < 2) return null
                                const dAttr = pts
                                    .map(
                                        (pt, i) =>
                                            `${i === 0 ? 'M' : 'L'} ${toX(pt.time).toFixed(1)} ${toY(
                                                pt.grams
                                            ).toFixed(1)}`
                                    )
                                    .join(' ')

                                return (
                                    <path
                                        key={u.id}
                                        d={dAttr}
                                        fill="none"
                                        stroke={u.color}
                                        strokeWidth="2.5"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                    />
                                )
                            })}

                            {/* Etichette asse X */}
                            <text
                                x={padL}
                                y={svgH - 6}
                                textAnchor="start"
                                fill="#64748B"
                                fontSize="10"
                                fontFamily={fontMono}
                            >
                                {formatHourMinute(computedData.startTimeMs)}
                            </text>
                            <text
                                x={padL + plotW / 2}
                                y={svgH - 6}
                                textAnchor="middle"
                                fill="#64748B"
                                fontSize="10"
                                fontFamily={fontMono}
                            >
                                {formatHourMinute(
                                    computedData.startTimeMs + timeSpan / 2
                                )}
                            </text>
                            <text
                                x={svgW - padR}
                                y={svgH - 6}
                                textAnchor="end"
                                fill="#64748B"
                                fontSize="10"
                                fontFamily={fontMono}
                            >
                                {formatHourMinute(computedData.endTimeMs)}
                            </text>
                        </svg>

                        {/* Legenda giocatori */}
                        <div
                            style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                gap: '14px',
                                marginTop: '10px',
                                paddingTop: '10px',
                                borderTop: '1px solid rgba(148, 163, 184, 0.1)'
                            }}
                        >
                            {computedData.userStats.map((u) => (
                                <div
                                    key={u.id}
                                    style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '6px',
                                        fontFamily: fontMono,
                                        fontSize: '11px',
                                        color: '#CBD5E1'
                                    }}
                                >
                                    <span
                                        style={{
                                            width: '8px',
                                            height: '8px',
                                            borderRadius: '2px',
                                            backgroundColor: u.color
                                        }}
                                    />
                                    <span>{u.nickname}</span>
                                </div>
                            ))}
                        </div>
                    </div>
                </section>

                {/* ====================================================================
            4. PREMI GIORNALIERI
        ==================================================================== */}
                <section style={{ marginBottom: '28px' }}>
                    <div
                        style={{
                            fontFamily: fontMono,
                            fontSize: '11px',
                            letterSpacing: '0.14em',
                            textTransform: 'uppercase',
                            color: '#64748B'
                        }}
                    >
                        PREMI GIORNALIERI
                    </div>
                    <h2
                        style={{
                            margin: '3px 0 12px',
                            fontSize: '24px',
                            fontWeight: 700,
                            letterSpacing: '-0.025em',
                            color: '#F8FAFC'
                        }}
                    >
                        Premi
                    </h2>

                    <div
                        style={{
                            display: 'grid',
                            gridTemplateColumns: '1fr 1fr',
                            gap: '10px'
                        }}
                    >
                        {/* RE DELLA BIRRA */}
                        <div
                            style={{
                                backgroundColor: '#0E1117',
                                border: '1px solid rgba(245, 158, 11, 0.24)',
                                borderRadius: '16px',
                                padding: '15px'
                            }}
                        >
                            <div style={{ fontSize: '20px' }}>🍺</div>
                            <div
                                style={{
                                    marginTop: '8px',
                                    fontFamily: fontMono,
                                    fontSize: '11px',
                                    color: '#94A3B8'
                                }}
                            >
                                Re della birra
                            </div>
                            <div
                                style={{
                                    marginTop: '3px',
                                    fontSize: '17px',
                                    fontWeight: 700,
                                    color: '#F8FAFC'
                                }}
                            >
                                {computedData.beerKing && computedData.beerKing.beerLiters > 0
                                    ? computedData.beerKing.nickname
                                    : '—'}
                            </div>
                            <div
                                style={{
                                    marginTop: '8px',
                                    fontFamily: fontMono,
                                    fontSize: '17px',
                                    fontWeight: 700,
                                    color: '#F59E0B',
                                    fontVariantNumeric: 'tabular-nums'
                                }}
                            >
                                {computedData.beerKing
                                    ? formatLiters(computedData.beerKing.beerLiters)
                                    : '0.0 L'}
                            </div>
                        </div>

                        {/* MACCHINA DA COCKTAIL */}
                        <div
                            style={{
                                backgroundColor: '#0E1117',
                                border: '1px solid rgba(56, 189, 248, 0.24)',
                                borderRadius: '16px',
                                padding: '15px'
                            }}
                        >
                            <div style={{ fontSize: '20px' }}>🍹</div>
                            <div
                                style={{
                                    marginTop: '8px',
                                    fontFamily: fontMono,
                                    fontSize: '11px',
                                    color: '#94A3B8'
                                }}
                            >
                                Macchina da cocktail
                            </div>
                            <div
                                style={{
                                    marginTop: '3px',
                                    fontSize: '17px',
                                    fontWeight: 700,
                                    color: '#F8FAFC'
                                }}
                            >
                                {computedData.cocktailMachine &&
                                    computedData.cocktailMachine.cocktailCount > 0
                                    ? computedData.cocktailMachine.nickname
                                    : '—'}
                            </div>
                            <div
                                style={{
                                    marginTop: '8px',
                                    fontFamily: fontMono,
                                    fontSize: '17px',
                                    fontWeight: 700,
                                    color: '#38BDF8',
                                    fontVariantNumeric: 'tabular-nums'
                                }}
                            >
                                {computedData.cocktailMachine
                                    ? `${computedData.cocktailMachine.cocktailCount} ${computedData.cocktailMachine.cocktailCount === 1
                                        ? 'cocktail'
                                        : 'cocktail'
                                    }`
                                    : '0 cocktail'}
                            </div>
                        </div>
                    </div>
                </section>

                {/* ====================================================================
            5. CRONOLOGIA BEVUTE DI OGGI CON FILTRI
        ==================================================================== */}
                <section>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'flex-end',
                            justifyContent: 'space-between',
                            marginBottom: '10px'
                        }}
                    >
                        <div>
                            <div
                                style={{
                                    fontFamily: fontMono,
                                    fontSize: '11px',
                                    letterSpacing: '0.14em',
                                    textTransform: 'uppercase',
                                    color: '#64748B'
                                }}
                            >
                                CRONOLOGIA
                            </div>
                            <h2
                                style={{
                                    margin: '3px 0 0',
                                    fontSize: '24px',
                                    fontWeight: 700,
                                    letterSpacing: '-0.025em',
                                    color: '#F8FAFC'
                                }}
                            >
                                Bevute di oggi
                            </h2>
                        </div>

                        <span
                            style={{
                                fontFamily: fontMono,
                                fontSize: '12px',
                                fontWeight: 700,
                                padding: '4px 10px',
                                borderRadius: '999px',
                                backgroundColor: '#0E1117',
                                border: '1px solid rgba(148, 163, 184, 0.18)',
                                color: '#CBD5E1',
                                fontVariantNumeric: 'tabular-nums'
                            }}
                        >
                            {filteredChronology.length}
                        </span>
                    </div>

                    {/* FILTRI PARTECIPANTI */}
                    <div
                        style={{
                            display: 'flex',
                            gap: '7px',
                            overflowX: 'auto',
                            paddingBottom: '10px',
                            marginBottom: '8px'
                        }}
                    >
                        <button
                            type="button"
                            onClick={() => setSelectedUserFilter('all')}
                            style={{
                                flexShrink: 0,
                                padding: '7px 13px',
                                borderRadius: '10px',
                                border:
                                    selectedUserFilter === 'all'
                                        ? '1px solid rgba(248, 250, 252, 0.45)'
                                        : '1px solid rgba(148, 163, 184, 0.14)',
                                backgroundColor:
                                    selectedUserFilter === 'all' ? '#F8FAFC' : '#0E1117',
                                color: selectedUserFilter === 'all' ? '#07080B' : '#94A3B8',
                                fontFamily: fontDisplay,
                                fontSize: '13px',
                                fontWeight: 600,
                                cursor: 'pointer'
                            }}
                        >
                            Tutti
                        </button>

                        {users.map((u) => {
                            const active = String(selectedUserFilter) === String(u.id)
                            return (
                                <button
                                    key={u.id}
                                    type="button"
                                    onClick={() => setSelectedUserFilter(String(u.id))}
                                    style={{
                                        flexShrink: 0,
                                        padding: '7px 13px',
                                        borderRadius: '10px',
                                        border: active
                                            ? '1px solid rgba(248, 250, 252, 0.45)'
                                            : '1px solid rgba(148, 163, 184, 0.14)',
                                        backgroundColor: active ? '#F8FAFC' : '#0E1117',
                                        color: active ? '#07080B' : '#94A3B8',
                                        fontFamily: fontDisplay,
                                        fontSize: '13px',
                                        fontWeight: 600,
                                        cursor: 'pointer'
                                    }}
                                >
                                    {u.nickname}
                                </button>
                            )
                        })}
                    </div>

                    {/* LISTA LOG */}
                    <div
                        style={{
                            backgroundColor: '#0E1117',
                            border: '1px solid rgba(148, 163, 184, 0.14)',
                            borderRadius: '16px',
                            overflow: 'hidden'
                        }}
                    >
                        {filteredChronology.length === 0 ? (
                            <div
                                style={{
                                    padding: '22px 16px',
                                    textAlign: 'center',
                                    fontFamily: fontMono,
                                    fontSize: '12px',
                                    color: '#64748B'
                                }}
                            >
                                Nessuna bevuta trovata con il filtro selezionato.
                            </div>
                        ) : (
                            filteredChronology.map((log, idx) => {
                                const drink = computedData.drinkMap.get(String(log.drink_id))
                                const player = userMap.get(String(log.user_id))
                                const isLast = idx === filteredChronology.length - 1

                                return (
                                    <div
                                        key={log.id}
                                        style={{
                                            padding: '12px 15px',
                                            borderBottom: isLast
                                                ? 'none'
                                                : '1px solid rgba(148, 163, 184, 0.1)',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: '12px'
                                        }}
                                    >
                                        <div
                                            style={{
                                                display: 'flex',
                                                alignItems: 'center',
                                                gap: '12px',
                                                minWidth: 0
                                            }}
                                        >
                                            <span style={{ fontSize: '20px', flexShrink: 0 }}>
                                                {drink?.emoji || '🍹'}
                                            </span>
                                            <div style={{ minWidth: 0 }}>
                                                <div
                                                    style={{
                                                        fontSize: '14px',
                                                        fontWeight: 700,
                                                        color: '#F8FAFC',
                                                        whiteSpace: 'nowrap',
                                                        overflow: 'hidden',
                                                        textOverflow: 'ellipsis'
                                                    }}
                                                >
                                                    {drink?.name || 'Bevuta'}
                                                </div>
                                                <div
                                                    style={{
                                                        fontSize: '12px',
                                                        color: '#94A3B8',
                                                        marginTop: '1px'
                                                    }}
                                                >
                                                    {player?.nickname || 'Utente'}
                                                </div>
                                            </div>
                                        </div>

                                        <div
                                            style={{
                                                fontFamily: fontMono,
                                                fontSize: '13px',
                                                fontWeight: 600,
                                                color: '#94A3B8',
                                                fontVariantNumeric: 'tabular-nums',
                                                flexShrink: 0
                                            }}
                                        >
                                            {formatHourMinute(log.created_at)}
                                        </div>
                                    </div>
                                )
                            })
                        )}
                    </div>
                </section>
            </div>

            <BottomNav showVacanza={true} />
        </main>
    )
}