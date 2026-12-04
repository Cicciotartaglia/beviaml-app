'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '../../lib/supabase'
import { TABLES } from '../../lib/tableNames'

export default function AdminPage() {
    const router = useRouter()

    const [password, setPassword] = useState('')
    const [unlocked, setUnlocked] = useState(false)

    // Configurazioni globali
    const [safeMode, setSafeMode] = useState(false)
    const [savingSafeMode, setSavingSafeMode] = useState(false)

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

    const ADMIN_PASSWORD = process.env.NEXT_PUBLIC_ADMIN_PASSWORD

    // ==========================================================================
    // CARICAMENTO STATO ATTUALE
    // ==========================================================================

    async function loadAdminData() {
        const [{ data: cfgRows }, { data: vacData, error: vacError }] = await Promise.all([
            supabase
                .from(TABLES.appConfig)
                .select('key, value, text_value')
                .in('key', ['active_vacation_slug', 'safe_mode']),
            supabase
                .from('vacations')
                .select('*')
                .order('created_at', { ascending: false })
        ])

        const slugRow = cfgRows?.find((r) => r.key === 'active_vacation_slug')
        const safeRow = cfgRows?.find((r) => r.key === 'safe_mode')

        setActiveVacationSlug(slugRow?.text_value || '')
        setSafeMode(Boolean(safeRow?.value))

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
    // SBLOCCO ADMIN
    // ==========================================================================

    function handleUnlock(e) {
        e.preventDefault()

        if (!ADMIN_PASSWORD) {
            setMessage('Password admin non configurata nel file .env.local')
            return
        }

        if (password === ADMIN_PASSWORD) {
            setUnlocked(true)
            setMessage('')
        } else {
            setMessage('Password errata.')
        }
    }

    // ==========================================================================
    // SWITCH FILTRO TRUCEZZE (SAFE MODE)
    // ==========================================================================

    async function toggleSafeMode() {
        if (savingSafeMode) return
        setSavingSafeMode(true)
        setMessage('')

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
            setMessage('Errore durante il salvataggio del filtro.')
            return
        }

        setSafeMode(nextValue)
        setMessage(
            nextValue
                ? 'Filtro trucezze ATTIVO: frasi spinte nascoste.'
                : 'Filtro trucezze DISATTIVATO: modalità amici attiva.'
        )
    }

    // ==========================================================================
    // CHIAMATA API ADMIN
    // ==========================================================================

    async function callAdminApi(body) {
        setLoading(true)
        setMessage('')

        try {
            const response = await fetch('/api/admin/sessions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    password,
                    ...body
                })
            })

            const result = await response.json()

            if (!response.ok) {
                setMessage(result.error || 'Errore operazione admin.')
                setLoading(false)
                return false
            }

            setMessage(result.message || 'Operazione completata.')
            await loadAdminData()
            setLoading(false)
            return true
        } catch (error) {
            console.error(error)
            setMessage('Errore di rete.')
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
            `Vuoi terminare e archiviare "${targetSlug}"? L'app entrerà in standby.`
        )
        if (!confirmed) return

        await callAdminApi({
            action: 'archive',
            slug: targetSlug
        })
    }

    // ==========================================================================
    // FORMATTAZIONE DATA
    // ==========================================================================

    function formatDate(dateString) {
        if (!dateString) return '—'
        return new Date(dateString).toLocaleString('it-IT', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
        })
    }

    // ==========================================================================
    // STILI RIUTILIZZABILI iOS DARK
    // ==========================================================================

    const cardStyle = {
        backgroundColor: '#111113',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: '22px',
        padding: '1.25rem',
        marginBottom: '1rem'
    }

    const inputStyle = {
        width: '100%',
        padding: '0.78rem 0.9rem',
        fontSize: '0.95rem',
        borderRadius: '14px',
        border: '1px solid rgba(255, 255, 255, 0.1)',
        backgroundColor: '#1C1C1E',
        color: '#F5F5F7',
        outline: 'none',
        boxSizing: 'border-box'
    }

    const labelStyle = {
        display: 'block',
        fontSize: '0.78rem',
        fontWeight: 500,
        color: '#8E8E93',
        marginBottom: '0.35rem'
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
                    color: '#F5F5F7',
                    padding: '2.5rem 1.25rem',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", sans-serif'
                }}
            >
                <div style={{ width: '100%', maxWidth: '400px' }}>
                    <header style={{ textAlign: 'center', marginBottom: '2rem' }}>
                        <div
                            style={{
                                display: 'inline-block',
                                padding: '0.28rem 0.7rem',
                                borderRadius: '999px',
                                backgroundColor: 'rgba(255, 255, 255, 0.06)',
                                border: '1px solid rgba(255, 255, 255, 0.08)',
                                fontSize: '0.7rem',
                                fontWeight: 600,
                                letterSpacing: '0.08em',
                                textTransform: 'uppercase',
                                color: '#8E8E93',
                                marginBottom: '0.75rem'
                            }}
                        >
                            Area Riservata
                        </div>

                        <h1
                            style={{
                                fontSize: '2.2rem',
                                fontWeight: 800,
                                letterSpacing: '-0.03em',
                                margin: 0
                            }}
                        >
                            Admin
                        </h1>
                    </header>

                    <form onSubmit={handleUnlock} style={cardStyle}>
                        <label style={labelStyle}>Password amministratore</label>
                        <input
                            type="password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Inserisci password"
                            style={{ ...inputStyle, marginBottom: '0.9rem' }}
                        />

                        {message && (
                            <div
                                style={{
                                    backgroundColor: 'rgba(255, 69, 58, 0.12)',
                                    border: '1px solid rgba(255, 69, 58, 0.3)',
                                    borderRadius: '12px',
                                    padding: '0.65rem 0.85rem',
                                    fontSize: '0.84rem',
                                    color: '#FF453A',
                                    marginBottom: '0.9rem'
                                }}
                            >
                                {message}
                            </div>
                        )}

                        <button
                            type="submit"
                            style={{
                                width: '100%',
                                padding: '0.85rem',
                                fontSize: '0.98rem',
                                fontWeight: 700,
                                borderRadius: '14px',
                                border: 'none',
                                backgroundColor: '#F5F5F7',
                                color: '#000000',
                                cursor: 'pointer'
                            }}
                        >
                            Sblocca pannello
                        </button>
                    </form>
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
                color: '#F5F5F7',
                padding: '1.75rem 1.1rem 4.5rem',
                fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", sans-serif'
            }}
        >
            <div style={{ width: '100%', maxWidth: '640px', margin: '0 auto' }}>
                {/* HEADER */}
                <header
                    style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: '1.5rem'
                    }}
                >
                    <div>
                        <div
                            style={{
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                letterSpacing: '0.08em',
                                textTransform: 'uppercase',
                                color: '#8E8E93'
                            }}
                        >
                            Pannello di controllo
                        </div>
                        <h1
                            style={{
                                margin: '0.2rem 0 0',
                                fontSize: '2rem',
                                fontWeight: 800,
                                letterSpacing: '-0.03em'
                            }}
                        >
                            Beviaml Admin
                        </h1>
                    </div>

                    <button
                        type="button"
                        onClick={() => router.push('/')}
                        style={{
                            backgroundColor: '#1C1C1E',
                            color: '#F5F5F7',
                            border: '1px solid rgba(255, 255, 255, 0.1)',
                            borderRadius: '12px',
                            padding: '0.55rem 0.9rem',
                            fontSize: '0.85rem',
                            fontWeight: 600,
                            cursor: 'pointer'
                        }}
                    >
                        Esci
                    </button>
                </header>

                {/* BANNER FEEDBACK */}
                {message && (
                    <div
                        style={{
                            backgroundColor: 'rgba(10, 132, 255, 0.12)',
                            border: '1px solid rgba(10, 132, 255, 0.3)',
                            borderRadius: '14px',
                            padding: '0.8rem 1rem',
                            fontSize: '0.88rem',
                            color: '#64D2FF',
                            marginBottom: '1rem'
                        }}
                    >
                        {message}
                    </div>
                )}

                {/* 1. FILTRO TRUCEZZE (SAFE MODE) */}
                <section style={cardStyle}>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '1rem'
                        }}
                    >
                        <div>
                            <div
                                style={{
                                    fontSize: '0.72rem',
                                    fontWeight: 600,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.07em',
                                    color: '#8E8E93',
                                    marginBottom: '0.25rem'
                                }}
                            >
                                Contenuti & Battute
                            </div>
                            <div style={{ fontSize: '1.05rem', fontWeight: 700, color: '#F5F5F7' }}>
                                Filtro trucezze (Safe Mode)
                            </div>
                            <p style={{ margin: '0.3rem 0 0', fontSize: '0.82rem', color: '#8E8E93', lineHeight: 1.4 }}>
                                {safeMode
                                    ? 'Attivo: frasi spinte nascoste per ospiti e serate tranquille.'
                                    : 'Disattivato: tutte le frasi truci e senza filtri sono visibili.'}
                            </p>
                        </div>

                        {/* iOS TOGGLE SWITCH */}
                        <button
                            type="button"
                            role="switch"
                            aria-checked={safeMode}
                            disabled={savingSafeMode}
                            onClick={toggleSafeMode}
                            style={{
                                flexShrink: 0,
                                width: '54px',
                                height: '32px',
                                borderRadius: '999px',
                                border: 'none',
                                padding: '3px',
                                backgroundColor: safeMode ? '#30D158' : '#3A3A3C',
                                cursor: savingSafeMode ? 'not-allowed' : 'pointer',
                                transition: 'background-color 0.25s ease',
                                display: 'flex',
                                alignItems: 'center'
                            }}
                        >
                            <span
                                style={{
                                    width: '26px',
                                    height: '26px',
                                    borderRadius: '50%',
                                    backgroundColor: '#FFFFFF',
                                    boxShadow: '0 2px 5px rgba(0, 0, 0, 0.35)',
                                    transform: safeMode ? 'translateX(22px)' : 'translateX(0px)',
                                    transition: 'transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1)'
                                }}
                            />
                        </button>
                    </div>
                </section>

                {/* 2. STATO SESSIONE ATTIVA */}
                <section style={cardStyle}>
                    <div
                        style={{
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            textTransform: 'uppercase',
                            letterSpacing: '0.07em',
                            color: '#8E8E93',
                            marginBottom: '0.4rem'
                        }}
                    >
                        Stato attuale
                    </div>

                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.75rem',
                            flexWrap: 'wrap'
                        }}
                    >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                            <span
                                style={{
                                    width: '10px',
                                    height: '10px',
                                    borderRadius: '50%',
                                    backgroundColor: activeVacationSlug ? '#30D158' : '#FF9F0A'
                                }}
                            />
                            <strong style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                                {activeVacationSlug || 'Standby (nessuna sessione attiva)'}
                            </strong>
                        </div>

                        {activeVacationSlug && (
                            <button
                                type="button"
                                disabled={loading}
                                onClick={() => handleArchiveSession(activeVacationSlug)}
                                style={{
                                    backgroundColor: 'rgba(255, 69, 58, 0.14)',
                                    color: '#FF453A',
                                    border: '1px solid rgba(255, 69, 58, 0.3)',
                                    borderRadius: '12px',
                                    padding: '0.5rem 0.85rem',
                                    fontSize: '0.82rem',
                                    fontWeight: 700,
                                    cursor: 'pointer'
                                }}
                            >
                                Termina e archivia
                            </button>
                        )}
                    </div>
                </section>

                {/* 3. CREA NUOVA SESSIONE */}
                <section style={cardStyle}>
                    <div
                        style={{
                            fontSize: '0.72rem',
                            fontWeight: 600,
                            textTransform: 'uppercase',
                            letterSpacing: '0.07em',
                            color: '#8E8E93',
                            marginBottom: '0.9rem'
                        }}
                    >
                        Nuova sessione
                    </div>

                    <form onSubmit={handleCreateSession} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
                            <div>
                                <label style={labelStyle}>Nome vacanza</label>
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
                                <label style={labelStyle}>Slug (tabella DB)</label>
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
                            <label style={labelStyle}>Timezone</label>
                            <input
                                type="text"
                                value={timezone}
                                onChange={(e) => setTimezone(e.target.value)}
                                placeholder="Europe/Rome"
                                required
                                style={inputStyle}
                            />
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
                            <div>
                                <label style={labelStyle}>Inizio (opzionale)</label>
                                <input
                                    type="datetime-local"
                                    value={startAt}
                                    onChange={(e) => setStartAt(e.target.value)}
                                    style={inputStyle}
                                />
                            </div>

                            <div>
                                <label style={labelStyle}>Fine (opzionale)</label>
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
                                marginTop: '0.25rem',
                                padding: '0.88rem',
                                fontSize: '0.98rem',
                                fontWeight: 700,
                                borderRadius: '14px',
                                border: 'none',
                                backgroundColor: '#F5F5F7',
                                color: '#000000',
                                cursor: loading ? 'not-allowed' : 'pointer',
                                opacity: loading ? 0.6 : 1
                            }}
                        >
                            {loading ? 'Creazione tabelle...' : 'Crea sessione'}
                        </button>
                    </form>
                </section>

                {/* 4. ELENCO SESSIONI ESISTENTI */}
                <section style={cardStyle}>
                    <div
                        style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            marginBottom: '0.9rem'
                        }}
                    >
                        <span
                            style={{
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                textTransform: 'uppercase',
                                letterSpacing: '0.07em',
                                color: '#8E8E93'
                            }}
                        >
                            Tutte le sessioni
                        </span>
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#636366' }}>
                            {vacations.length}
                        </span>
                    </div>

                    {vacations.length === 0 ? (
                        <div style={{ textAlign: 'center', color: '#636366', fontSize: '0.88rem', padding: '1rem 0' }}>
                            Nessuna sessione presente.
                        </div>
                    ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                            {vacations.map((v) => {
                                const isActive = v.slug === activeVacationSlug
                                return (
                                    <div
                                        key={v.slug}
                                        style={{
                                            backgroundColor: '#1C1C1E',
                                            border: isActive
                                                ? '1px solid rgba(48, 209, 88, 0.4)'
                                                : '1px solid rgba(255, 255, 255, 0.06)',
                                            borderRadius: '16px',
                                            padding: '0.95rem 1rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: '0.75rem',
                                            flexWrap: 'wrap'
                                        }}
                                    >
                                        <div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                                <strong style={{ fontSize: '1rem', fontWeight: 700, color: '#F5F5F7' }}>
                                                    {v.title}
                                                </strong>
                                                <span
                                                    style={{
                                                        fontSize: '0.68rem',
                                                        fontWeight: 700,
                                                        textTransform: 'uppercase',
                                                        letterSpacing: '0.06em',
                                                        padding: '0.18rem 0.5rem',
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

                                            <div style={{ fontSize: '0.78rem', color: '#8E8E93', marginTop: '0.3rem' }}>
                                                Slug: <span style={{ color: '#D1D1D6' }}>{v.slug}</span> · {v.timezone}
                                            </div>

                                            <div style={{ fontSize: '0.75rem', color: '#636366', marginTop: '0.15rem' }}>
                                                {formatDate(v.start_at)} → {formatDate(v.end_at)}
                                            </div>
                                        </div>

                                        {!isActive && (
                                            <button
                                                type="button"
                                                disabled={loading}
                                                onClick={() => handleActivateSession(v.slug)}
                                                style={{
                                                    backgroundColor: '#0A84FF',
                                                    color: '#FFFFFF',
                                                    border: 'none',
                                                    borderRadius: '11px',
                                                    padding: '0.5rem 0.85rem',
                                                    fontSize: '0.82rem',
                                                    fontWeight: 700,
                                                    cursor: 'pointer'
                                                }}
                                            >
                                                Rendi attiva
                                            </button>
                                        )}
                                    </div>
                                )
                            })}
                        </div>
                    )}
                </section>
            </div>
        </main>
    )
}