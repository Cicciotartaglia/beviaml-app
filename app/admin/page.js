'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import { TABLES } from '../../lib/tableNames'

const ADMIN_PIN = '1234'

export default function AdminPage() {
    const router = useRouter()

    const [password, setPassword] = useState('')
    const [unlocked, setUnlocked] = useState(false)

    // Configurazioni globali
    const [safeMode, setSafeMode] = useState(false)
    const [savingSafeMode, setSavingSafeMode] = useState(false)

    const [showVacationPage, setShowVacationPage] = useState(true)
    const [savingVacationToggle, setSavingVacationToggle] = useState(false)

    // Sessioni
    const [vacations, setVacations] = useState([])
    const [activeVacationSlug, setActiveVacationSlug] = useState('')

    // Form nuova sessione
    const [title, setTitle] = useState('')
    const [slug, setSlug] = useState('')
    const [timezone, setTimezone] = useState('Europe/Rome')
    const [startAt, setStartAt] = useState('')
    const [endAt, setEndAt] = useState('')

    // Feedback
    const [loading, setLoading] = useState(false)
    const [message, setMessage] = useState('')
    const [isError, setIsError] = useState(false)

    // ==========================================================================
    // CARICAMENTO STATO ATTUALE
    // ==========================================================================

    async function loadAdminData() {
        const [{ data: cfgRows }, { data: vacData, error: vacError }] = await Promise.all([
            supabase
                .from(TABLES.appConfig)
                .select('key, value, text_value')
                .in('key', ['active_vacation_slug', 'safe_mode', 'show_vacation_page']),
            supabase
                .from('vacations')
                .select('*')
                .order('created_at', { ascending: false })
        ])

        const slugRow = cfgRows?.find((r) => r.key === 'active_vacation_slug')
        const safeRow = cfgRows?.find((r) => r.key === 'safe_mode')
        const vacToggleRow = cfgRows?.find((r) => r.key === 'show_vacation_page')

        setActiveVacationSlug(slugRow?.text_value || '')
        setSafeMode(Boolean(safeRow?.value))

        if (vacToggleRow === undefined || vacToggleRow === null) {
            setShowVacationPage(true)
        } else if (typeof vacToggleRow.value === 'boolean') {
            setShowVacationPage(vacToggleRow.value)
        } else if (vacToggleRow.text_value === 'false') {
            setShowVacationPage(false)
        } else {
            setShowVacationPage(Boolean(vacToggleRow.value ?? true))
        }

        if (vacError) {
            console.error('Errore caricamento vacations:', vacError)
            setVacations([])
            return
        }

        setVacations(vacData || [])
    }

    useEffect(() => {
        if (!unlocked) return
        loadAdminData()
    }, [unlocked])

    // ==========================================================================
    // SBLOCCO ADMIN (PIN 1234)
    // ==========================================================================

    function handleUnlock(e) {
        e.preventDefault()

        if (password.trim() === ADMIN_PIN) {
            setUnlocked(true)
            setMessage('')
            setIsError(false)
        } else {
            setIsError(true)
            setMessage('Codice errato.')
        }
    }

    // ==========================================================================
    // SWITCH FILTRO TRUCEZZE (SAFE MODE)
    // ==========================================================================

    async function toggleSafeMode() {
        if (savingSafeMode) return
        setSavingSafeMode(true)
        setMessage('')
        setIsError(false)

        const nextValue = !safeMode

        const { error } = await supabase
            .from(TABLES.appConfig)
            .upsert(
                {
                    key: 'safe_mode',
                    value: nextValue
                },
                { onConflict: 'key' }
            )

        setSavingSafeMode(false)

        if (error) {
            console.error('Errore aggiornamento safe_mode:', error)
            setIsError(true)
            setMessage('Errore durante il salvataggio del filtro.')
            return
        }

        setSafeMode(nextValue)
        setIsError(false)
        setMessage(
            nextValue
                ? 'Filtro trucezze attivo: contenuti spinti nascosti.'
                : 'Filtro trucezze disattivato: modalità amici attiva.'
        )
    }

    // ==========================================================================
    // SWITCH VISUALIZZAZIONE PAGINA VACANZA
    // ==========================================================================

    async function toggleVacationPage() {
        if (savingVacationToggle) return
        setSavingVacationToggle(true)
        setMessage('')
        setIsError(false)

        const nextValue = !showVacationPage

        const { error } = await supabase
            .from(TABLES.appConfig)
            .upsert(
                {
                    key: 'show_vacation_page',
                    value: nextValue
                },
                { onConflict: 'key' }
            )

        setSavingVacationToggle(false)

        if (error) {
            console.error('Errore aggiornamento show_vacation_page:', error)
            setIsError(true)
            setMessage('Errore durante il salvataggio visibilità pagina Vacanza.')
            return
        }

        setShowVacationPage(nextValue)
        setIsError(false)
        setMessage(
            nextValue
                ? 'Pagina Vacanza attivata e visibile.'
                : 'Pagina Vacanza disattivata e nascosta.'
        )
    }

    // ==========================================================================
    // CHIAMATA API ADMIN
    // ==========================================================================

    async function callAdminApi(body) {
        setLoading(true)
        setMessage('')
        setIsError(false)

        try {
            const response = await fetch('/api/admin/sessions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    password: password.trim() || ADMIN_PIN,
                    ...body
                })
            })

            const result = await response.json()

            if (!response.ok) {
                setIsError(true)
                setMessage(result.error || 'Errore operazione admin.')
                setLoading(false)
                return false
            }

            setIsError(false)
            setMessage(result.message || 'Operazione completata.')
            await loadAdminData()
            setLoading(false)
            return true
        } catch (error) {
            console.error(error)
            setIsError(true)
            setMessage('Errore di connessione con il server.')
            setLoading(false)
            return false
        }
    }

    // ==========================================================================
    // CREA NUOVA SESSIONE
    // ==========================================================================

    async function handleCreateSession(e) {
        e.preventDefault()

        const ok = await callAdminApi({
            action: 'create',
            title,
            slug,
            timezone,
            startAt: startAt ? new Date(startAt).toISOString() : null,
            endAt: endAt ? new Date(endAt).toISOString() : null
        })

        if (ok) {
            setTitle('')
            setSlug('')
            setStartAt('')
            setEndAt('')
        }
    }

    // ==========================================================================
    // ATTIVA / ARCHIVIA SESSIONE
    // ==========================================================================

    async function handleActivateSession(targetSlug) {
        await callAdminApi({
            action: 'activate',
            slug: targetSlug
        })
    }

    async function handleArchiveSession(targetSlug) {
        const confirmed = window.confirm(
            `Terminare e archiviare "${targetSlug}"? L'app entrerà in standby.`
        )
        if (!confirmed) return

        await callAdminApi({
            action: 'archive',
            slug: targetSlug
        })
    }

    function formatDate(dateString) {
        if (!dateString) return '—'
        return new Date(dateString).toLocaleString('it-IT', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        })
    }

    // ==========================================================================
    // STILI iOS GROUPED DARK
    // ==========================================================================

    const fontStack =
        '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", system-ui, sans-serif'

    const sectionTitleStyle = {
        fontSize: '12px',
        fontWeight: 600,
        letterSpacing: '0.06em',
        textTransform: 'uppercase',
        color: '#8E8E93',
        marginBottom: '8px',
        paddingLeft: '14px'
    }

    const groupedCardStyle = {
        backgroundColor: '#1C1C1E',
        borderRadius: '16px',
        border: '1px solid rgba(255, 255, 255, 0.07)',
        overflow: 'hidden',
        marginBottom: '24px'
    }

    const inputStyle = {
        width: '100%',
        padding: '12px 14px',
        fontSize: '15px',
        fontWeight: 400,
        borderRadius: '12px',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        backgroundColor: '#2C2C2E',
        color: '#FFFFFF',
        outline: 'none',
        boxSizing: 'border-box',
        fontFamily: fontStack
    }

    function renderSwitch(checked, disabled, onClick, label) {
        return (
            <button
                type="button"
                role="switch"
                aria-checked={checked}
                aria-label={label}
                disabled={disabled}
                onClick={onClick}
                style={{
                    flexShrink: 0,
                    width: '51px',
                    height: '31px',
                    borderRadius: '999px',
                    border: 'none',
                    padding: '2px',
                    backgroundColor: checked ? '#30D158' : '#39393D',
                    cursor: disabled ? 'not-allowed' : 'pointer',
                    transition: 'background-color 0.22s ease',
                    display: 'flex',
                    alignItems: 'center'
                }}
            >
                <span
                    style={{
                        width: '27px',
                        height: '27px',
                        borderRadius: '50%',
                        backgroundColor: '#FFFFFF',
                        boxShadow: '0 2px 4px rgba(0, 0, 0, 0.35)',
                        transform: checked ? 'translateX(20px)' : 'translateX(0px)',
                        transition: 'transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)'
                    }}
                />
            </button>
        )
    }

    // ==========================================================================
    // SCHERMATA BLOCCO PASSWORD
    // ==========================================================================

    if (!unlocked) {
        return (
            <main
                style={{
                    minHeight: '100vh',
                    backgroundColor: '#000000',
                    color: '#FFFFFF',
                    padding: '24px 20px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: fontStack
                }}
            >
                <div style={{ width: '100%', maxWidth: '380px' }}>
                    <div style={{ textAlign: 'center', marginBottom: '28px' }}>
                        <div
                            style={{
                                width: '54px',
                                height: '54px',
                                borderRadius: '16px',
                                backgroundColor: '#1C1C1E',
                                border: '1px solid rgba(255, 255, 255, 0.09)',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                margin: '0 auto 14px',
                                fontSize: '22px'
                            }}
                        >
                            🔒
                        </div>

                        <h1
                            style={{
                                fontSize: '28px',
                                fontWeight: 700,
                                letterSpacing: '-0.03em',
                                margin: 0,
                                color: '#FFFFFF'
                            }}
                        >
                            Amministrazione
                        </h1>
                        <p
                            style={{
                                margin: '6px 0 0',
                                fontSize: '14px',
                                color: '#8E8E93',
                                fontWeight: 400
                            }}
                        >
                            Inserisci il codice di accesso per gestire Beviaml.
                        </p>
                    </div>

                    <form
                        onSubmit={handleUnlock}
                        style={{
                            backgroundColor: '#1C1C1E',
                            borderRadius: '20px',
                            border: '1px solid rgba(255, 255, 255, 0.08)',
                            padding: '20px'
                        }}
                    >
                        <input
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Codice"
                            autoFocus
                            style={{
                                ...inputStyle,
                                marginBottom: '12px',
                                textAlign: 'center',
                                letterSpacing: '0.14em'
                            }}
                        />

                        {message && (
                            <div
                                style={{
                                    backgroundColor: 'rgba(255, 69, 58, 0.12)',
                                    borderRadius: '11px',
                                    padding: '10px 12px',
                                    fontSize: '13px',
                                    color: '#FF453A',
                                    textAlign: 'center',
                                    marginBottom: '12px'
                                }}
                            >
                                {message}
                            </div>
                        )}

                        <button
                            type="submit"
                            style={{
                                width: '100%',
                                padding: '13px',
                                fontSize: '15px',
                                fontWeight: 600,
                                letterSpacing: '-0.01em',
                                borderRadius: '12px',
                                border: 'none',
                                backgroundColor: '#0A84FF',
                                color: '#FFFFFF',
                                cursor: 'pointer',
                                fontFamily: fontStack
                            }}
                        >
                            Continua
                        </button>
                    </form>

                    <button
                        type="button"
                        onClick={() => router.push('/home')}
                        style={{
                            display: 'block',
                            margin: '18px auto 0',
                            background: 'none',
                            border: 'none',
                            color: '#8E8E93',
                            fontSize: '14px',
                            fontWeight: 500,
                            cursor: 'pointer',
                            fontFamily: fontStack
                        }}
                    >
                        Torna indietro
                    </button>
                </div>
            </main>
        )
    }

    // ==========================================================================
    // INTERFACCIA ADMIN COMPLETA
    // ==========================================================================

    return (
        <main
            style={{
                minHeight: '100vh',
                backgroundColor: '#000000',
                color: '#FFFFFF',
                padding: '20px 16px 64px',
                fontFamily: fontStack
            }}
        >
            <div style={{ width: '100%', maxWidth: '580px', margin: '0 auto' }}>
                {/* HEADER */}
                <header
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '24px',
                        padding: '0 4px'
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
                            Impostazioni
                        </div>
                        <h1
                            style={{
                                margin: '2px 0 0',
                                fontSize: '30px',
                                fontWeight: 700,
                                letterSpacing: '-0.03em',
                                lineHeight: 1.1
                            }}
                        >
                            Admin
                        </h1>
                    </div>

                    <button
                        type="button"
                        onClick={() => router.push('/home')}
                        style={{
                            backgroundColor: '#1C1C1E',
                            color: '#0A84FF',
                            border: '1px solid rgba(255, 255, 255, 0.08)',
                            borderRadius: '999px',
                            padding: '8px 16px',
                            fontSize: '14px',
                            fontWeight: 600,
                            cursor: 'pointer',
                            fontFamily: fontStack
                        }}
                    >
                        Fine
                    </button>
                </header>

                {/* BANNER FEEDBACK */}
                {message && (
                    <div
                        style={{
                            backgroundColor: isError
                                ? 'rgba(255, 69, 58, 0.14)'
                                : 'rgba(48, 209, 88, 0.14)',
                            border: isError
                                ? '1px solid rgba(255, 69, 58, 0.28)'
                                : '1px solid rgba(48, 209, 88, 0.28)',
                            borderRadius: '14px',
                            padding: '12px 14px',
                            fontSize: '13px',
                            fontWeight: 500,
                            color: isError ? '#FF453A' : '#30D158',
                            marginBottom: '20px'
                        }}
                    >
                        {message}
                    </div>
                )}

                {/* 1. CONTENUTI & VISIBILITÀ */}
                <div style={sectionTitleStyle}>Contenuti e visibilità</div>
                <section style={groupedCardStyle}>
                    {/* PAGINA VACANZA ON/OFF */}
                    <div
                        style={{
                            padding: '14px 16px',
                            borderBottom: '1px solid rgba(255, 255, 255, 0.07)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '14px'
                        }}
                    >
                        <div>
                            <div style={{ fontSize: '16px', fontWeight: 500, color: '#FFFFFF' }}>
                                Pagina Vacanza
                            </div>
                            <div style={{ fontSize: '13px', color: '#8E8E93', marginTop: '2px', lineHeight: 1.35 }}>
                                {showVacationPage
                                    ? 'Attiva · Visibile nella navigazione'
                                    : 'Disattivata · Nascosta agli utenti'}
                            </div>
                        </div>

                        {renderSwitch(
                            showVacationPage,
                            savingVacationToggle,
                            toggleVacationPage,
                            'Attiva o disattiva pagina Vacanza'
                        )}
                    </div>

                    {/* FILTRO TRUCEZZE */}
                    <div
                        style={{
                            padding: '14px 16px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '14px'
                        }}
                    >
                        <div>
                            <div style={{ fontSize: '16px', fontWeight: 500, color: '#FFFFFF' }}>
                                Filtro trucezze
                            </div>
                            <div style={{ fontSize: '13px', color: '#8E8E93', marginTop: '2px', lineHeight: 1.35 }}>
                                {safeMode
                                    ? 'Attivo · Frasi spinte nascoste'
                                    : 'Disattivato · Tutte le frasi visibili'}
                            </div>
                        </div>

                        {renderSwitch(
                            safeMode,
                            savingSafeMode,
                            toggleSafeMode,
                            'Attiva o disattiva filtro trucezze'
                        )}
                    </div>
                </section>

                {/* 2. SESSIONE ATTIVA */}
                <div style={sectionTitleStyle}>Sessione corrente</div>
                <section style={groupedCardStyle}>
                    <div
                        style={{
                            padding: '14px 16px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '12px'
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <span
                                style={{
                                    width: '9px',
                                    height: '9px',
                                    borderRadius: '50%',
                                    backgroundColor: activeVacationSlug ? '#30D158' : '#FF9F0A'
                                }}
                            />
                            <div>
                                <div style={{ fontSize: '16px', fontWeight: 600, color: '#FFFFFF' }}>
                                    {activeVacationSlug || 'Standby'}
                                </div>
                                <div style={{ fontSize: '12px', color: '#8E8E93', marginTop: '1px' }}>
                                    {activeVacationSlug ? 'In corso' : 'Nessuna vacanza attiva'}
                                </div>
                            </div>
                        </div>

                        {activeVacationSlug && (
                            <button
                                type="button"
                                disabled={loading}
                                onClick={() => handleArchiveSession(activeVacationSlug)}
                                style={{
                                    backgroundColor: 'rgba(255, 69, 58, 0.14)',
                                    color: '#FF453A',
                                    border: 'none',
                                    borderRadius: '10px',
                                    padding: '8px 12px',
                                    fontSize: '13px',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    fontFamily: fontStack
                                }}
                            >
                                Archivia
                            </button>
                        )}
                    </div>
                </section>

                {/* 3. NUOVA SESSIONE */}
                <div style={sectionTitleStyle}>Crea nuova vacanza</div>
                <section style={{ ...groupedCardStyle, padding: '16px' }}>
                    <form onSubmit={handleCreateSession} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', color: '#8E8E93', marginBottom: '5px' }}>
                                    Titolo
                                </label>
                                <input
                                    type="text"
                                    value={title}
                                    onChange={(e) => setTitle(e.target.value)}
                                    placeholder="Ibiza 2027"
                                    required
                                    style={inputStyle}
                                />
                            </div>

                            <div>
                                <label style={{ display: 'block', fontSize: '12px', color: '#8E8E93', marginBottom: '5px' }}>
                                    Slug database
                                </label>
                                <input
                                    type="text"
                                    value={slug}
                                    onChange={(e) => setSlug(e.target.value)}
                                    placeholder="ibiza_2027"
                                    required
                                    style={inputStyle}
                                />
                            </div>
                        </div>

                        <div>
                            <label style={{ display: 'block', fontSize: '12px', color: '#8E8E93', marginBottom: '5px' }}>
                                Fuso orario
                            </label>
                            <input
                                type="text"
                                value={timezone}
                                onChange={(e) => setTimezone(e.target.value)}
                                placeholder="Europe/Rome"
                                required
                                style={inputStyle}
                            />
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                            <div>
                                <label style={{ display: 'block', fontSize: '12px', color: '#8E8E93', marginBottom: '5px' }}>
                                    Inizio (opz.)
                                </label>
                                <input
                                    type="datetime-local"
                                    value={startAt}
                                    onChange={(e) => setStartAt(e.target.value)}
                                    style={inputStyle}
                                />
                            </div>

                            <div>
                                <label style={{ display: 'block', fontSize: '12px', color: '#8E8E93', marginBottom: '5px' }}>
                                    Fine (opz.)
                                </label>
                                <input
                                    type="datetime-local"
                                    value={endAt}
                                    onChange={(e) => setEndAt(e.target.value)}
                                    style={inputStyle}
                                />
                            </div>
                        </div>

                        <button
                            type="submit"
                            disabled={loading}
                            style={{
                                width: '100%',
                                marginTop: '4px',
                                padding: '13px',
                                fontSize: '15px',
                                fontWeight: 600,
                                borderRadius: '12px',
                                border: 'none',
                                backgroundColor: '#0A84FF',
                                color: '#FFFFFF',
                                cursor: loading ? 'not-allowed' : 'pointer',
                                opacity: loading ? 0.55 : 1,
                                fontFamily: fontStack
                            }}
                        >
                            {loading ? 'Creazione in corso...' : 'Crea sessione'}
                        </button>
                    </form>
                </section>

                {/* 4. STORICO SESSIONI */}
                <div style={sectionTitleStyle}>Tutte le sessioni ({vacations.length})</div>
                <section style={groupedCardStyle}>
                    {vacations.length === 0 ? (
                        <div style={{ padding: '24px', textAlign: 'center', color: '#8E8E93', fontSize: '14px' }}>
                            Nessuna sessione registrata.
                        </div>
                    ) : (
                        vacations.map((v, idx) => {
                            const isActive = v.slug === activeVacationSlug
                            const isLast = idx === vacations.length - 1

                            return (
                                <div
                                    key={v.slug}
                                    style={{
                                        padding: '14px 16px',
                                        borderBottom: isLast ? 'none' : '1px solid rgba(255, 255, 255, 0.07)',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '12px'
                                    }}
                                >
                                    <div style={{ minWidth: 0 }}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                            <span style={{ fontSize: '16px', fontWeight: 600, color: '#FFFFFF' }}>
                                                {v.title}
                                            </span>
                                            <span
                                                style={{
                                                    fontSize: '11px',
                                                    fontWeight: 600,
                                                    padding: '2px 8px',
                                                    borderRadius: '999px',
                                                    backgroundColor: isActive
                                                        ? 'rgba(48, 209, 88, 0.16)'
                                                        : 'rgba(255, 255, 255, 0.08)',
                                                    color: isActive ? '#30D158' : '#8E8E93'
                                                }}
                                            >
                                                {isActive ? 'Attiva' : v.status}
                                            </span>
                                        </div>

                                        <div style={{ fontSize: '12px', color: '#8E8E93', marginTop: '3px' }}>
                                            {v.slug} · {v.timezone}
                                        </div>

                                        <div style={{ fontSize: '11px', color: '#636366', marginTop: '2px' }}>
                                            {formatDate(v.start_at)} → {formatDate(v.end_at)}
                                        </div>
                                    </div>

                                    {!isActive && (
                                        <button
                                            type="button"
                                            disabled={loading}
                                            onClick={() => handleActivateSession(v.slug)}
                                            style={{
                                                flexShrink: 0,
                                                backgroundColor: 'rgba(10, 132, 255, 0.15)',
                                                color: '#0A84FF',
                                                border: 'none',
                                                borderRadius: '10px',
                                                padding: '8px 12px',
                                                fontSize: '13px',
                                                fontWeight: 600,
                                                cursor: 'pointer',
                                                fontFamily: fontStack
                                            }}
                                        >
                                            Attiva
                                        </button>
                                    )}
                                </div>
                            )
                        })
                    )}
                </section>
            </div>
        </main>
    )
}