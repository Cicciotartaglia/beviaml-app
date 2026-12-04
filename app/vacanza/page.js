'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'

import {
    CartesianGrid,
    Cell,
    Line,
    LineChart,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis
} from 'recharts'

import { supabase } from '../../lib/supabase'
import {
    TABLES,
    getVacationTables
} from '../../lib/tableNames'
import styles from './vacanza.module.css'

export default function VacanzaPage() {
    const router = useRouter()

    const [sessionTables, setSessionTables] = useState(null)
    const [sessionResolved, setSessionResolved] = useState(false)
    const [vacationPageEnabled, setVacationPageEnabled] = useState(true)

    const [vacanzaTitle, setVacanzaTitle] = useState('')
    const [vacanzaStart, setVacanzaStart] = useState(null)
    const [vacationTimezone, setVacationTimezone] = useState('Europe/Rome')

    const [activeTab, setActiveTab] = useState('alcohol')
    const [showFullRanking, setShowFullRanking] = useState(false)

    const [logs, setLogs] = useState([])
    const [drinks, setDrinks] = useState([])
    const [users, setUsers] = useState([])
    const [peaks, setPeaks] = useState([])

    const [counters, setCounters] = useState({
        beer: 0,
        cocktail: 0,
        shot: 0
    })

    const [rankingAlcohol, setRankingAlcohol] = useState([])
    const [rankingRelative, setRankingRelative] = useState([])
    const [rankingPeak, setRankingPeak] = useState([])

    const [judgmentDayAward, setJudgmentDayAward] = useState(null)
    const [consistencyAward, setConsistencyAward] = useState(null)
    const [bestDayAward, setBestDayAward] = useState(null)

    const [selectedPieUserId, setSelectedPieUserId] = useState(null)
    const [historyUserId, setHistoryUserId] = useState('all')
    const [historyDay, setHistoryDay] = useState('all')

    const USER_COLORS = [
        '#0A84FF',
        '#30D158',
        '#FF9F0A',
        '#FF453A',
        '#BF5AF2',
        '#64D2FF',
        '#FFD60A',
        '#FF375F'
    ]

    const DRINK_CATEGORY_COLORS = {
        beer: '#FF9F0A',
        cocktail: '#BF5AF2',
        shot: '#0A84FF'
    }

    function parseBooleanConfig(row, defaultValue = true) {
        if (!row) return defaultValue
        if (typeof row.value === 'boolean') return row.value
        if (typeof row.text_value === 'string') {
            const normalized = row.text_value.trim().toLowerCase()
            if (normalized === 'false' || normalized === '0') return false
            if (normalized === 'true' || normalized === '1') return true
        }
        if (row.value !== null && row.value !== undefined) {
            return Boolean(row.value)
        }
        return defaultValue
    }

    function gramsOfAlcohol(drink) {
        return (
            Number(drink.volume_ml) *
            (Number(drink.perc_alc) / 100) *
            0.789
        )
    }

    function getAlcoholDayStart(timestamp) {
        const date = new Date(timestamp)
        const start = new Date(date)
        start.setHours(8, 0, 0, 0)
        if (date.getHours() < 8) {
            start.setDate(start.getDate() - 1)
        }
        return start
    }

    async function loadVacationLogs() {
        const vacationNow = new Date().toISOString()

        const { data } = await supabase
            .from(sessionTables.drinkLogs)
            .select('*')
            .gte('created_at', new Date(vacanzaStart).toISOString())
            .lte('created_at', vacationNow)
            .order('created_at', { ascending: true })

        return data || []
    }

    async function loadVacationPeaks() {
        const vacationNow = new Date().toISOString()

        const { data } = await supabase
            .from(sessionTables.dailyBacPeaks)
            .select('*')
            .gte('peak_time', new Date(vacanzaStart).toISOString())
            .lte('peak_time', vacationNow)

        return data || []
    }

    function computeCounters(logs, drinks) {
        const result = {
            beer: 0,
            cocktail: 0,
            shot: 0
        }

        for (const log of logs) {
            const drink = drinks.find(
                (d) => String(d.id) === String(log.drink_id)
            )
            if (!drink) continue
            if (drink.category === 'beer') result.beer++
            if (drink.category === 'cocktail') result.cocktail++
            if (drink.category === 'shot') result.shot++
        }

        return result
    }

    function computeAlcoholRanking(logs, drinks, users) {
        const userMap = {}

        for (const user of users) {
            userMap[user.id] = {
                userId: user.id,
                name: user.nickname,
                weight: Number(user.peso_kg),
                totalGrams: 0
            }
        }

        for (const log of logs) {
            const drink = drinks.find(
                (d) => String(d.id) === String(log.drink_id)
            )
            if (!drink) continue
            const entry = userMap[log.user_id]
            if (!entry) continue
            entry.totalGrams += gramsOfAlcohol(drink)
        }

        return Object.values(userMap).sort((a, b) => {
            if (b.totalGrams !== a.totalGrams) {
                return b.totalGrams - a.totalGrams
            }
            return a.weight - b.weight
        })
    }

    function computeRelativeRanking(alcoholRanking) {
        return alcoholRanking
            .map((entry) => {
                const gramsPerKg =
                    entry.weight > 0 ? entry.totalGrams / entry.weight : 0
                return {
                    ...entry,
                    gramsPerKg
                }
            })
            .sort((a, b) => b.gramsPerKg - a.gramsPerKg)
    }

    function computeVacationPeakRanking(peaks, users) {
        const userMap = {}

        for (const user of users) {
            userMap[user.id] = {
                userId: user.id,
                name: user.nickname,
                weight: Number(user.peso_kg),
                peakBac: 0,
                peakTime: null
            }
        }

        for (const peak of peaks) {
            const current = userMap[peak.user_id]
            if (!current) continue
            const bacValue = Number(peak.peak_bac)
            if (bacValue > current.peakBac) {
                userMap[peak.user_id] = {
                    ...current,
                    peakBac: bacValue,
                    peakTime: peak.peak_time
                }
            }
        }

        return Object.values(userMap).sort((a, b) => {
            if (b.peakBac !== a.peakBac) {
                return b.peakBac - a.peakBac
            }
            return a.weight - b.weight
        })
    }

    function computeJudgmentDayAward(logs, drinks) {
        const dailyMap = {}

        for (const log of logs) {
            const dayStart = getAlcoholDayStart(log.created_at)
            const key = dayStart.toISOString()

            if (!dailyMap[key]) {
                dailyMap[key] = {
                    dayStart,
                    totalGrams: 0
                }
            }

            const drink = drinks.find(
                (d) => String(d.id) === String(log.drink_id)
            )
            if (!drink) continue

            dailyMap[key].totalGrams += gramsOfAlcohol(drink)
        }

        const allDays = Object.values(dailyMap).sort(
            (a, b) => b.totalGrams - a.totalGrams
        )

        return allDays[0] || null
    }

    function computeConsistencyAward(logs, drinks, users) {
        const THRESHOLD = 90
        const userDayMap = {}
        const perUserPerDay = {}

        for (const user of users) {
            userDayMap[user.id] = {
                userId: user.id,
                name: user.nickname,
                weight: Number(user.peso_kg),
                daysAboveThreshold: 0,
                totalGrams: 0
            }
        }

        for (const log of logs) {
            const drink = drinks.find(
                (d) => String(d.id) === String(log.drink_id)
            )
            if (!drink) continue

            const entry = userDayMap[log.user_id]
            if (!entry) continue

            const dayStart = getAlcoholDayStart(log.created_at)
            const dayKey = dayStart.toISOString()

            if (!perUserPerDay[log.user_id]) perUserPerDay[log.user_id] = {}
            if (!perUserPerDay[log.user_id][dayKey]) perUserPerDay[log.user_id][dayKey] = 0

            const grams = gramsOfAlcohol(drink)
            perUserPerDay[log.user_id][dayKey] += grams
            entry.totalGrams += grams
        }

        for (const userId in perUserPerDay) {
            for (const dayKey in perUserPerDay[userId]) {
                if (perUserPerDay[userId][dayKey] >= THRESHOLD) {
                    userDayMap[userId].daysAboveThreshold++
                }
            }
        }

        const ranking = Object.values(userDayMap).sort((a, b) => {
            if (b.daysAboveThreshold !== a.daysAboveThreshold) {
                return b.daysAboveThreshold - a.daysAboveThreshold
            }
            if (b.totalGrams !== a.totalGrams) {
                return b.totalGrams - a.totalGrams
            }
            return a.weight - b.weight
        })

        return ranking[0] || null
    }

    function computeBestSingleDayAward(logs, drinks, users) {
        const perUserPerDay = {}

        for (const log of logs) {
            const drink = drinks.find(
                (d) => String(d.id) === String(log.drink_id)
            )
            if (!drink) continue

            const dayStart = getAlcoholDayStart(log.created_at)
            const dayKey = dayStart.toISOString()

            if (!perUserPerDay[log.user_id]) perUserPerDay[log.user_id] = {}
            if (!perUserPerDay[log.user_id][dayKey]) {
                perUserPerDay[log.user_id][dayKey] = {
                    totalGrams: 0,
                    dayStart
                }
            }

            perUserPerDay[log.user_id][dayKey].totalGrams += gramsOfAlcohol(drink)
        }

        let best = null

        for (const user of users) {
            const userDays = perUserPerDay[user.id] || {}
            for (const dayKey in userDays) {
                const entry = userDays[dayKey]
                if (!best || entry.totalGrams > best.totalGrams) {
                    best = {
                        userId: user.id,
                        name: user.nickname,
                        totalGrams: entry.totalGrams,
                        dayStart: entry.dayStart
                    }
                }
            }
        }

        return best
    }

    function formatTime(timestamp) {
        if (!timestamp) return '—'
        return new Date(timestamp).toLocaleString('it-IT', {
            weekday: 'long',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            timeZone: vacationTimezone
        })
    }

    function formatAwardDay(date) {
        if (!date) return ''
        return new Date(date).toLocaleDateString('it-IT', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            timeZone: vacationTimezone
        })
    }

    function formatChartDay(timestamp) {
        return new Date(timestamp).toLocaleDateString('it-IT', {
            weekday: 'short',
            day: 'numeric',
            timeZone: vacationTimezone
        })
    }

    // ==========================================================================
    // RISOLUZIONE SESSIONE ATTIVA E VISIBILITÀ PAGINA VACANZA
    // ==========================================================================

    useEffect(() => {
        let cancelled = false

        async function resolveActiveSession() {
            const { data: configRows } = await supabase
                .from(TABLES.appConfig)
                .select('key, value, text_value')
                .in('key', ['active_vacation_slug', 'show_vacation_page'])

            if (cancelled) return

            const slugRow = configRows?.find((r) => r.key === 'active_vacation_slug')
            const toggleRow = configRows?.find((r) => r.key === 'show_vacation_page')

            const isEnabled = parseBooleanConfig(toggleRow, true)
            setVacationPageEnabled(isEnabled)

            if (!isEnabled) {
                setSessionResolved(true)
                return
            }

            const slug = slugRow?.text_value?.trim()

            if (!slug) {
                setSessionResolved(true)
                router.replace('/standby')
                return
            }

            const tables = getVacationTables(slug)

            const { data: vacation } = await supabase
                .from('vacations')
                .select('title, start_at, timezone')
                .eq('slug', slug)
                .maybeSingle()

            if (cancelled) return

            setSessionTables(tables)
            setVacanzaTitle(vacation?.title || slug)
            setVacanzaStart(vacation?.start_at || null)
            setVacationTimezone(vacation?.timezone || 'Europe/Rome')

            setSessionResolved(true)
        }

        resolveActiveSession()

        return () => {
            cancelled = true
        }
    }, [router])

    // ==========================================================================
    // CARICAMENTO INIZIALE
    // ==========================================================================

    useEffect(() => {
        if (
            !vacationPageEnabled ||
            !sessionResolved ||
            !sessionTables ||
            !vacanzaStart
        ) {
            return
        }

        async function load() {
            const loadedLogs = await loadVacationLogs()
            const loadedPeaks = await loadVacationPeaks()

            const { data: drinksData } = await supabase
                .from(TABLES.drinks)
                .select('*')

            const { data: usersData } = await supabase
                .from(sessionTables.users)
                .select('*')
                .order('id', { ascending: true })

            const safeDrinks = drinksData || []
            const safeUsers = usersData || []

            setLogs(loadedLogs)
            setPeaks(loadedPeaks)
            setDrinks(safeDrinks)
            setUsers(safeUsers)

            if (safeUsers.length > 0) {
                setSelectedPieUserId(safeUsers[0].id)
            }

            const alcoholRanking = computeAlcoholRanking(
                loadedLogs,
                safeDrinks,
                safeUsers
            )

            setRankingAlcohol(alcoholRanking)
            setRankingRelative(computeRelativeRanking(alcoholRanking))
            setCounters(computeCounters(loadedLogs, safeDrinks))
            setRankingPeak(computeVacationPeakRanking(loadedPeaks, safeUsers))
            setJudgmentDayAward(computeJudgmentDayAward(loadedLogs, safeDrinks))
            setConsistencyAward(
                computeConsistencyAward(loadedLogs, safeDrinks, safeUsers)
            )
            setBestDayAward(
                computeBestSingleDayAward(loadedLogs, safeDrinks, safeUsers)
            )
        }

        load()
    }, [
        vacationPageEnabled,
        sessionResolved,
        sessionTables,
        vacanzaStart
    ])

    const activeRanking =
        activeTab === 'alcohol'
            ? rankingAlcohol
            : activeTab === 'relative'
                ? rankingRelative
                : rankingPeak

    const podium = useMemo(() => activeRanking.slice(0, 3), [activeRanking])

    const lastPlace = useMemo(() => {
        if (activeRanking.length === 0) return null
        return activeRanking[activeRanking.length - 1]
    }, [activeRanking])

    const userColorMap = useMemo(() => {
        const result = {}
        users.forEach((user, index) => {
            result[user.id] = USER_COLORS[index % USER_COLORS.length]
        })
        return result
    }, [users])

    const vacationChartData = useMemo(() => {
        if (logs.length === 0 || users.length === 0) return []

        const dailyMap = {}

        for (const log of logs) {
            const drink = drinks.find(
                (d) => String(d.id) === String(log.drink_id)
            )
            if (!drink) continue

            const dayStart = getAlcoholDayStart(log.created_at)
            const dayKey = dayStart.toISOString()

            if (!dailyMap[dayKey]) {
                dailyMap[dayKey] = {
                    timestamp: dayStart.getTime(),
                    users: {}
                }
            }

            if (!dailyMap[dayKey].users[log.user_id]) {
                dailyMap[dayKey].users[log.user_id] = 0
            }

            dailyMap[dayKey].users[log.user_id] += gramsOfAlcohol(drink)
        }

        const days = Object.values(dailyMap).sort(
            (a, b) => a.timestamp - b.timestamp
        )

        const cumulative = {}
        users.forEach((user) => {
            cumulative[user.id] = 0
        })

        const result = []

        for (const day of days) {
            const point = {
                time: day.timestamp
            }

            users.forEach((user) => {
                cumulative[user.id] += day.users[user.id] || 0
                point[`user_${user.id}`] = cumulative[user.id]
            })

            result.push(point)
        }

        return result
    }, [logs, drinks, users])

    const vacationChartYMax = useMemo(() => {
        const maxGrams = rankingAlcohol.reduce(
            (max, entry) => Math.max(max, entry.totalGrams),
            0
        )

        if (maxGrams <= 0) return 100
        return Math.max(100, Math.ceil(maxGrams / 100) * 100)
    }, [rankingAlcohol])

    function VacationTooltip({ active, payload, label }) {
        if (!active || !payload || payload.length === 0) return null

        const sortedPayload = [...payload].sort(
            (a, b) => Number(b.value) - Number(a.value)
        )

        return (
            <div className={styles.chartTooltip}>
                <div className={styles.chartTooltipTime}>
                    {formatChartDay(label)}
                </div>

                {sortedPayload.map((item) => (
                    <div key={item.dataKey} className={styles.chartTooltipRow}>
                        <div className={styles.chartTooltipUser}>
                            <span
                                className={styles.chartTooltipDot}
                                style={{ background: item.color }}
                            />
                            {item.name}
                        </div>

                        <strong>
                            {Math.round(Number(item.value))} g
                        </strong>
                    </div>
                ))}
            </div>
        )
    }

    const selectedPieData = useMemo(() => {
        if (selectedPieUserId == null) return []

        const counts = {
            beer: 0,
            cocktail: 0,
            shot: 0
        }

        for (const log of logs) {
            if (String(log.user_id) !== String(selectedPieUserId)) continue

            const drink = drinks.find(
                (d) => String(d.id) === String(log.drink_id)
            )
            if (!drink) continue

            if (counts[drink.category] !== undefined) {
                counts[drink.category]++
            }
        }

        return [
            {
                key: 'beer',
                name: 'Birra',
                value: counts.beer,
                color: DRINK_CATEGORY_COLORS.beer
            },
            {
                key: 'cocktail',
                name: 'Drink',
                value: counts.cocktail,
                color: DRINK_CATEGORY_COLORS.cocktail
            },
            {
                key: 'shot',
                name: 'Shot',
                value: counts.shot,
                color: DRINK_CATEGORY_COLORS.shot
            }
        ].filter((entry) => entry.value > 0)
    }, [logs, drinks, selectedPieUserId])

    const selectedPieUser = useMemo(
        () =>
            users.find(
                (user) => String(user.id) === String(selectedPieUserId)
            ) || null,
        [users, selectedPieUserId]
    )

    const selectedPieTotal = useMemo(
        () => selectedPieData.reduce((total, entry) => total + entry.value, 0),
        [selectedPieData]
    )

    function getVacationDayKey(timestamp) {
        const date = new Date(timestamp)

        const formatter = new Intl.DateTimeFormat('en-CA', {
            timeZone: vacationTimezone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            hourCycle: 'h23'
        })

        const parts = formatter.formatToParts(date)
        const values = {}

        for (const part of parts) {
            if (part.type !== 'literal') {
                values[part.type] = part.value
            }
        }

        let year = Number(values.year)
        let month = Number(values.month)
        let day = Number(values.day)
        const hour = Number(values.hour)

        if (hour < 8) {
            const previousDay = new Date(Date.UTC(year, month - 1, day - 1))
            year = previousDay.getUTCFullYear()
            month = previousDay.getUTCMonth() + 1
            day = previousDay.getUTCDate()
        }

        return [
            year,
            String(month).padStart(2, '0'),
            String(day).padStart(2, '0')
        ].join('-')
    }

    const availableHistoryDays = useMemo(() => {
        const uniqueDays = new Set()
        for (const log of logs) {
            uniqueDays.add(getVacationDayKey(log.created_at))
        }
        return Array.from(uniqueDays).sort()
    }, [logs])

    function formatHistoryDay(dayKey) {
        if (!dayKey) return ''
        const date = new Date(`${dayKey}T12:00:00Z`)
        return date.toLocaleDateString('it-IT', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            timeZone: 'UTC'
        })
    }

    function formatHistoryTime(timestamp) {
        return new Date(timestamp).toLocaleTimeString('it-IT', {
            hour: '2-digit',
            minute: '2-digit',
            timeZone: vacationTimezone
        })
    }

    function formatHistoryDateTime(timestamp) {
        return new Date(timestamp).toLocaleString('it-IT', {
            weekday: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            timeZone: vacationTimezone
        })
    }

    const filteredHistoryLogs = useMemo(() => {
        let result = [...logs]

        if (historyUserId !== 'all') {
            result = result.filter(
                (log) => String(log.user_id) === String(historyUserId)
            )
        }

        if (historyDay !== 'all') {
            result = result.filter(
                (log) => getVacationDayKey(log.created_at) === historyDay
            )
        }

        return result.sort(
            (a, b) =>
                new Date(b.created_at).getTime() -
                new Date(a.created_at).getTime()
        )
    }, [logs, historyUserId, historyDay])

    function getRankingValue(entry) {
        if (activeTab === 'alcohol') return `${Math.round(entry.totalGrams)} g`
        if (activeTab === 'relative') return `${entry.gramsPerKg.toFixed(2)} g/kg`
        return entry.peakBac.toFixed(2)
    }

    function getRankingSecondary(entry) {
        if (activeTab === 'relative') {
            return `${Math.round(entry.totalGrams)} g · ${entry.weight} kg`
        }
        if (activeTab === 'peak') {
            return `Picco ${formatTime(entry.peakTime)}`
        }
        return null
    }

    function renderRankingEntry(entry, medal) {
        if (!entry) return null
        const secondary = getRankingSecondary(entry)

        return (
            <div className={styles.rankingRow}>
                <div className={styles.rankingIdentity}>
                    <span className={styles.medal}>{medal}</span>
                    <div>
                        <div className={styles.rankingName}>{entry.name}</div>
                        {secondary && (
                            <div className={styles.rankingSecondary}>
                                {secondary}
                            </div>
                        )}
                    </div>
                </div>

                <div className={styles.rankingValue}>
                    {getRankingValue(entry)}
                </div>
            </div>
        )
    }

    // ==========================================================================
    // PAGINA VACANZA DISATTIVATA DA ADMIN
    // ==========================================================================

    if (sessionResolved && !vacationPageEnabled) {
        return (
            <main className={styles.page}>
                <div className={styles.container}>
                    <header className={styles.header}>
                        <div>
                            <div className={styles.eyebrow}>RIEPILOGO VACANZA</div>
                            <h1 className={styles.title}>Vacanza</h1>
                        </div>

                        <button
                            className={styles.homeButton}
                            onClick={() => router.push('/home')}
                            aria-label="Torna alla Home"
                        >
                            ←
                        </button>
                    </header>

                    <div className={styles.emptyState}>
                        La visualizzazione della pagina Vacanza è attualmente disattivata.
                    </div>

                    <button
                        className={styles.secondaryButton}
                        onClick={() => router.push('/home')}
                    >
                        Torna alla Home
                    </button>
                </div>
            </main>
        )
    }

    return (
        <main className={styles.page}>
            <div className={styles.container}>
                <header className={styles.header}>
                    <div>
                        <div className={styles.eyebrow}>RIEPILOGO VACANZA</div>
                        <h1 className={styles.title}>{vacanzaTitle}</h1>
                    </div>

                    <button
                        className={styles.homeButton}
                        onClick={() => router.push('/home')}
                        aria-label="Torna alla Home"
                    >
                        ←
                    </button>
                </header>

                <section className={styles.counterCard}>
                    <div className={styles.counterItem}>
                        <span className={styles.counterEmoji}>🍺</span>
                        <div>
                            <strong>{counters.beer}</strong>
                            <span>Birre</span>
                        </div>
                    </div>

                    <div className={styles.counterDivider} />

                    <div className={styles.counterItem}>
                        <span className={styles.counterEmoji}>🍹</span>
                        <div>
                            <strong>{counters.cocktail}</strong>
                            <span>Drink</span>
                        </div>
                    </div>

                    <div className={styles.counterDivider} />

                    <div className={styles.counterItem}>
                        <span className={styles.counterEmoji}>🥃</span>
                        <div>
                            <strong>{counters.shot}</strong>
                            <span>Shot</span>
                        </div>
                    </div>
                </section>

                <section className={styles.section}>
                    <div className={styles.sectionHeader}>
                        <div>
                            <div className={styles.eyebrow}>PREMI VACANZA</div>
                            <h2 className={styles.sectionTitle}>Hall of fame</h2>
                        </div>
                    </div>

                    <div className={styles.awardsGrid}>
                        {judgmentDayAward && (
                            <div className={styles.awardCard}>
                                <span className={styles.awardEmoji}>⚖️</span>
                                <div className={styles.awardLabel}>
                                    Giorno del giudizio
                                </div>
                                <strong className={styles.awardValue}>
                                    {Math.round(judgmentDayAward.totalGrams)} g
                                </strong>
                                <div className={styles.awardSecondary}>
                                    {formatAwardDay(judgmentDayAward.dayStart)}
                                </div>
                            </div>
                        )}

                        {consistencyAward && (
                            <div className={styles.awardCard}>
                                <span className={styles.awardEmoji}>🔁</span>
                                <div className={styles.awardLabel}>Instancabile</div>
                                <strong className={styles.awardName}>
                                    {consistencyAward.name}
                                </strong>
                                <div className={styles.awardSecondary}>
                                    {consistencyAward.daysAboveThreshold} giorni sopra 90 g
                                </div>
                            </div>
                        )}

                        {bestDayAward && (
                            <div className={styles.awardCard}>
                                <span className={styles.awardEmoji}>🌟</span>
                                <div className={styles.awardLabel}>
                                    24 ore di fama
                                </div>
                                <strong className={styles.awardName}>
                                    {bestDayAward.name}
                                </strong>
                                <div className={styles.awardValueSmall}>
                                    {Math.round(bestDayAward.totalGrams)} g
                                </div>
                                <div className={styles.awardSecondary}>
                                    {formatAwardDay(bestDayAward.dayStart)}
                                </div>
                            </div>
                        )}
                    </div>
                </section>

                <section className={styles.section}>
                    <div className={styles.sectionHeader}>
                        <div>
                            <div className={styles.eyebrow}>COMPETIZIONE</div>
                            <h2 className={styles.sectionTitle}>Classifica</h2>
                        </div>
                    </div>

                    <div className={styles.segmentedControl}>
                        <button
                            className={
                                activeTab === 'alcohol' ? styles.segmentActive : ''
                            }
                            onClick={() => {
                                setActiveTab('alcohol')
                                setShowFullRanking(false)
                            }}
                        >
                            Grammi
                        </button>

                        <button
                            className={
                                activeTab === 'relative' ? styles.segmentActive : ''
                            }
                            onClick={() => {
                                setActiveTab('relative')
                                setShowFullRanking(false)
                            }}
                        >
                            g / kg
                        </button>

                        <button
                            className={
                                activeTab === 'peak' ? styles.segmentActive : ''
                            }
                            onClick={() => {
                                setActiveTab('peak')
                                setShowFullRanking(false)
                            }}
                        >
                            Picco BAC
                        </button>
                    </div>

                    <div className={styles.rankingCard}>
                        {renderRankingEntry(podium[0], '🥇')}
                        {renderRankingEntry(podium[1], '🥈')}
                        {renderRankingEntry(podium[2], '🥉')}
                    </div>

                    {lastPlace && (
                        <div className={styles.lastPlaceCard}>
                            <div>
                                <div className={styles.lastPlaceLabel}>
                                    IL DISPIACERE
                                </div>
                                <strong>{lastPlace.name}</strong>
                            </div>

                            <div className={styles.lastPlaceValue}>
                                {getRankingValue(lastPlace)}
                            </div>
                        </div>
                    )}

                    <button
                        className={styles.secondaryButton}
                        onClick={() => setShowFullRanking((prev) => !prev)}
                    >
                        {showFullRanking
                            ? 'Nascondi classifica completa'
                            : 'Vedi classifica completa'}
                    </button>

                    {showFullRanking && (
                        <div className={styles.fullRanking}>
                            {activeRanking.map((entry, index) => {
                                const secondary = getRankingSecondary(entry)

                                return (
                                    <div
                                        key={entry.userId}
                                        className={styles.fullRankingRow}
                                    >
                                        <div className={styles.fullRankingLeft}>
                                            <span className={styles.rankNumber}>
                                                {index + 1}
                                            </span>
                                            <div>
                                                <strong>{entry.name}</strong>
                                                {secondary && (
                                                    <div className={styles.rankingSecondary}>
                                                        {secondary}
                                                    </div>
                                                )}
                                            </div>
                                        </div>

                                        <strong className={styles.fullRankingValue}>
                                            {getRankingValue(entry)}
                                        </strong>
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </section>

                <section className={styles.section}>
                    <div className={styles.sectionHeader}>
                        <div>
                            <div className={styles.eyebrow}>ANDAMENTO</div>
                            <h2 className={styles.sectionTitle}>
                                La gara della vacanza
                            </h2>
                        </div>
                    </div>

                    <div className={styles.chartCard}>
                        {vacationChartData.length > 0 ? (
                            <>
                                <div className={styles.chartWrapper}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <LineChart
                                            data={vacationChartData}
                                            margin={{
                                                top: 12,
                                                right: 8,
                                                bottom: 6,
                                                left: -8
                                            }}
                                        >
                                            <CartesianGrid
                                                stroke="#1d1d20"
                                                strokeDasharray="3 3"
                                                vertical={false}
                                            />

                                            <XAxis
                                                dataKey="time"
                                                tickFormatter={formatChartDay}
                                                tick={{ fill: '#8e8e93', fontSize: 11 }}
                                                axisLine={false}
                                                tickLine={false}
                                                minTickGap={20}
                                            />

                                            <YAxis
                                                domain={[0, vacationChartYMax]}
                                                tickFormatter={(value) =>
                                                    `${Math.round(value)}g`
                                                }
                                                tick={{ fill: '#8e8e93', fontSize: 11 }}
                                                axisLine={false}
                                                tickLine={false}
                                                width={54}
                                            />

                                            <Tooltip content={<VacationTooltip />} />

                                            {users.map((user) => (
                                                <Line
                                                    key={user.id}
                                                    type="monotone"
                                                    dataKey={`user_${user.id}`}
                                                    name={user.nickname}
                                                    stroke={userColorMap[user.id]}
                                                    strokeWidth={2.4}
                                                    dot={{ r: 3 }}
                                                    activeDot={{ r: 5 }}
                                                    isAnimationActive={false}
                                                />
                                            ))}
                                        </LineChart>
                                    </ResponsiveContainer>
                                </div>

                                <div className={styles.chartLegend}>
                                    {users.map((user) => (
                                        <div
                                            key={user.id}
                                            className={styles.chartLegendItem}
                                        >
                                            <span
                                                className={styles.chartLegendDot}
                                                style={{
                                                    background: userColorMap[user.id]
                                                }}
                                            />
                                            {user.nickname}
                                        </div>
                                    ))}
                                </div>
                            </>
                        ) : (
                            <div className={styles.emptyState}>
                                Il grafico comparirà quando saranno presenti dati della vacanza.
                            </div>
                        )}
                    </div>
                </section>

                <section className={styles.section}>
                    <div className={styles.sectionHeader}>
                        <div>
                            <div className={styles.eyebrow}>PREFERENZE</div>
                            <h2 className={styles.sectionTitle}>Cosa ha bevuto?</h2>
                        </div>
                    </div>

                    <div className={styles.filterScroller}>
                        {users.map((user) => (
                            <button
                                key={user.id}
                                className={`${styles.filterChip} ${String(selectedPieUserId) === String(user.id)
                                        ? styles.filterChipActive
                                        : ''
                                    }`}
                                onClick={() => setSelectedPieUserId(user.id)}
                            >
                                {user.nickname}
                            </button>
                        ))}
                    </div>

                    <div className={styles.pieCard}>
                        {selectedPieData.length > 0 ? (
                            <>
                                <div className={styles.pieTitle}>
                                    {selectedPieUser?.nickname}
                                </div>

                                <div className={styles.pieChartWrapper}>
                                    <ResponsiveContainer width="100%" height="100%">
                                        <PieChart>
                                            <Pie
                                                data={selectedPieData}
                                                dataKey="value"
                                                nameKey="name"
                                                cx="50%"
                                                cy="50%"
                                                innerRadius={68}
                                                outerRadius={102}
                                                paddingAngle={3}
                                                stroke="none"
                                            >
                                                {selectedPieData.map((entry) => (
                                                    <Cell
                                                        key={entry.key}
                                                        fill={entry.color}
                                                    />
                                                ))}
                                            </Pie>

                                            <Tooltip
                                                formatter={(value, name) => [
                                                    `${value} bevute`,
                                                    name
                                                ]}
                                                contentStyle={{
                                                    background: '#121214',
                                                    border: '1px solid #343438',
                                                    borderRadius: '12px',
                                                    color: '#f5f5f7'
                                                }}
                                            />
                                        </PieChart>
                                    </ResponsiveContainer>

                                    <div className={styles.pieCenter}>
                                        <strong>{selectedPieTotal}</strong>
                                        <span>bevute</span>
                                    </div>
                                </div>

                                <div className={styles.pieLegend}>
                                    {selectedPieData.map((entry) => {
                                        const percentage =
                                            selectedPieTotal > 0
                                                ? (entry.value / selectedPieTotal) * 100
                                                : 0

                                        return (
                                            <div
                                                key={entry.key}
                                                className={styles.pieLegendRow}
                                            >
                                                <div className={styles.pieLegendName}>
                                                    <span
                                                        className={styles.pieLegendDot}
                                                        style={{ background: entry.color }}
                                                    />
                                                    {entry.name}
                                                </div>

                                                <div className={styles.pieLegendValue}>
                                                    {entry.value}{' '}
                                                    <span>({Math.round(percentage)}%)</span>
                                                </div>
                                            </div>
                                        )
                                    })}
                                </div>
                            </>
                        ) : (
                            <div className={styles.emptyState}>
                                Nessuna bevuta registrata per questo utente.
                            </div>
                        )}
                    </div>
                </section>

                <section className={styles.section}>
                    <div className={styles.sectionHeader}>
                        <div>
                            <div className={styles.eyebrow}>REGISTRO</div>
                            <h2 className={styles.sectionTitle}>Storico bevute</h2>
                        </div>

                        <div className={styles.historyCount}>
                            {filteredHistoryLogs.length}
                        </div>
                    </div>

                    <div className={styles.historyFilters}>
                        <div className={styles.historyFilterGroup}>
                            <label className={styles.historyFilterLabel}>
                                Utente
                            </label>

                            <select
                                className={styles.historySelect}
                                value={historyUserId}
                                onChange={(e) => setHistoryUserId(e.target.value)}
                            >
                                <option value="all">Tutti</option>
                                {users.map((user) => (
                                    <option key={user.id} value={user.id}>
                                        {user.nickname}
                                    </option>
                                ))}
                            </select>
                        </div>

                        <div className={styles.historyFilterGroup}>
                            <label className={styles.historyFilterLabel}>
                                Giorno
                            </label>

                            <select
                                className={styles.historySelect}
                                value={historyDay}
                                onChange={(e) => setHistoryDay(e.target.value)}
                            >
                                <option value="all">Tutti i giorni</option>
                                {availableHistoryDays.map((dayKey) => (
                                    <option key={dayKey} value={dayKey}>
                                        {formatHistoryDay(dayKey)}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>

                    <div className={styles.historyList}>
                        {filteredHistoryLogs.length > 0 ? (
                            filteredHistoryLogs.map((log) => {
                                const drink = drinks.find(
                                    (d) => String(d.id) === String(log.drink_id)
                                )
                                const logUser = users.find(
                                    (user) => String(user.id) === String(log.user_id)
                                )

                                if (!sessionResolved || !sessionTables) {
                                    return null
                                }

                                return (
                                    <div key={log.id} className={styles.historyRow}>
                                        <div className={styles.historyLeft}>
                                            <div className={styles.historyEmoji}>
                                                {drink?.emoji}
                                            </div>

                                            <div className={styles.historyText}>
                                                <div className={styles.historyDrink}>
                                                    {drink?.name || 'Bevuta'}
                                                </div>

                                                <div className={styles.historyUser}>
                                                    {logUser?.nickname || 'Utente'}
                                                </div>
                                            </div>
                                        </div>

                                        <div className={styles.historyTime}>
                                            {historyDay === 'all'
                                                ? formatHistoryDateTime(log.created_at)
                                                : formatHistoryTime(log.created_at)}
                                        </div>
                                    </div>
                                )
                            })
                        ) : (
                            <div className={styles.emptyState}>
                                Nessuna bevuta corrisponde ai filtri selezionati.
                            </div>
                        )}
                    </div>
                </section>
            </div>
        </main>
    )
}