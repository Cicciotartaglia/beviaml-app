'use client'

import { useMemo } from 'react'

export default function BacPreviewShowcase({ bac = 0, soberText = '', logs = [], drinks = [] }) {
    const maxBac = 2.0
    const progress = Math.max(0, Math.min(bac / maxBac, 1))

    // Stato e colore dinamico stile iOS
    function getStatusMeta(val) {
        if (val < 0.05) {
            return { label: 'Sobrio', color: '#30D158', glow: 'rgba(48, 209, 88, 0.25)' }
        }
        if (val < 0.5) {
            return { label: 'Leggero', color: '#64D2FF', glow: 'rgba(100, 210, 255, 0.25)' }
        }
        if (val < 1.0) {
            return { label: 'Brillo', color: '#FF9F0A', glow: 'rgba(255, 159, 10, 0.28)' }
        }
        if (val < 1.5) {
            return { label: 'Alto', color: '#FF453A', glow: 'rgba(255, 69, 58, 0.32)' }
        }
        return { label: 'Critico', color: '#FF2D55', glow: 'rgba(255, 45, 85, 0.38)' }
    }

    const status = getStatusMeta(bac)

    // ============================================================================
    // OPZIONE A: ANELLO ACTIVITY iOS (Apple Fitness / Salute)
    // ============================================================================
    const ringSize = 210
    const strokeWidth = 18
    const radius = (ringSize - strokeWidth) / 2
    const circumference = 2 * Math.PI * radius
    const strokeDashoffset = circumference * (1 - progress)

    // ============================================================================
    // OPZIONE B: BARRA A TACCHE SEGMENTATE (24 tacche)
    // ============================================================================
    const totalSegments = 24
    const activeSegments = Math.round(progress * totalSegments)

    // ============================================================================
    // OPZIONE C: CURVA SPARKLINE ANDAMENTO GIORNATA
    // ============================================================================
    const sparklinePoints = useMemo(() => {
        const now = Date.now()
        const hoursBack = 8
        const steps = 16
        const points = []

        const recentLogs = logs
            .filter((l) => new Date(l.created_at).getTime() >= now - (hoursBack + 6) * 3600 * 1000)
            .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime())

        for (let i = 0; i <= steps; i++) {
            const targetTime = now - ((steps - i) / steps) * hoursBack * 3600 * 1000
            let simBac = 0
            let lastT = null

            for (const log of recentLogs) {
                const t = new Date(log.created_at).getTime()
                if (t > targetTime) break
                const drink = drinks.find((d) => String(d.id) === String(log.drink_id))
                if (!drink) continue

                if (lastT !== null) {
                    simBac = Math.max(0, simBac - 0.15 * ((t - lastT) / 3600000))
                }
                const grams = Number(drink.volume_ml) * (Number(drink.perc_alc) / 100) * 0.789
                simBac += grams / (75 * 0.68)
                lastT = t
            }

            if (lastT !== null) {
                simBac = Math.max(0, simBac - 0.15 * ((targetTime - lastT) / 3600000))
            }

            points.push(i === steps ? bac : Math.min(maxBac, simBac))
        }

        return points
    }, [logs, drinks, bac])

    const sparkWidth = 320
    const sparkHeight = 76
    const sparkPeak = Math.max(0.6, ...sparklinePoints)
    const sparkCoords = sparklinePoints.map((val, idx) => {
        const x = (idx / (sparklinePoints.length - 1)) * sparkWidth
        const y = sparkHeight - 10 - (val / sparkPeak) * (sparkHeight - 22)
        return { x, y }
    })

    const linePath = sparkCoords
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' ')
    const areaPath = `${linePath} L ${sparkWidth} ${sparkHeight} L 0 ${sparkHeight} Z`
    const lastCoord = sparkCoords[sparkCoords.length - 1]

    const cardStyle = {
        backgroundColor: '#111113',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: '24px',
        padding: '1.25rem',
        marginBottom: '0.95rem',
    }

    const badgeTagStyle = {
        display: 'inline-block',
        fontSize: '0.68rem',
        fontWeight: 700,
        letterSpacing: '0.08em',
        textTransform: 'uppercase',
        color: '#8E8E93',
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: '999px',
        padding: '0.24rem 0.65rem',
        marginBottom: '0.85rem',
    }

    return (
        <div>
            {/* =====================================================================
          OPZIONE A: ANELLO ACTIVITY iOS
      ===================================================================== */}
            <div style={cardStyle}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={badgeTagStyle}>Opzione A · Anello iOS</span>
                    <span
                        style={{
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            color: status.color,
                            backgroundColor: status.glow,
                            padding: '0.22rem 0.6rem',
                            borderRadius: '999px',
                        }}
                    >
                        {status.label}
                    </span>
                </div>

                <div style={{ position: 'relative', width: ringSize, height: ringSize, margin: '0.35rem auto 0.6rem' }}>
                    <svg width={ringSize} height={ringSize} style={{ transform: 'rotate(-90deg)' }}>
                        <circle
                            cx={ringSize / 2}
                            cy={ringSize / 2}
                            r={radius}
                            fill="none"
                            stroke="rgba(255, 255, 255, 0.08)"
                            strokeWidth={strokeWidth}
                        />
                        <circle
                            cx={ringSize / 2}
                            cy={ringSize / 2}
                            r={radius}
                            fill="none"
                            stroke={status.color}
                            strokeWidth={strokeWidth}
                            strokeLinecap="round"
                            strokeDasharray={circumference}
                            strokeDashoffset={strokeDashoffset}
                            style={{
                                transition: 'stroke-dashoffset 0.6s cubic-bezier(0.2, 0.8, 0.2, 1), stroke 0.3s ease',
                                filter: `drop-shadow(0 0 10px ${status.glow})`,
                            }}
                        />
                    </svg>

                    <div
                        style={{
                            position: 'absolute',
                            inset: 0,
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            justifyContent: 'center',
                        }}
                    >
                        <span style={{ fontSize: '0.7rem', fontWeight: 600, color: '#8E8E93', letterSpacing: '0.06em' }}>
                            BAC STIMATO
                        </span>
                        <strong
                            style={{
                                fontSize: '2.75rem',
                                fontWeight: 800,
                                letterSpacing: '-0.04em',
                                lineHeight: 1.05,
                                color: '#F5F5F7',
                            }}
                        >
                            {bac.toFixed(2)}
                        </strong>
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, color: '#636366' }}>g/L</span>
                    </div>
                </div>

                <div style={{ textAlign: 'center', fontSize: '0.86rem', color: '#8E8E93', fontWeight: 500 }}>
                    {soberText}
                </div>
            </div>

            {/* =====================================================================
          OPZIONE B: BARRA A TACCHE SEGMENTATE
      ===================================================================== */}
            <div style={cardStyle}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={badgeTagStyle}>Opzione B · Tacche iOS</span>
                    <span
                        style={{
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            color: status.color,
                            backgroundColor: status.glow,
                            padding: '0.22rem 0.6rem',
                            borderRadius: '999px',
                        }}
                    >
                        {status.label}
                    </span>
                </div>

                <div
                    style={{
                        display: 'flex',
                        alignItems: 'baseline',
                        justifyContent: 'space-between',
                        marginBottom: '0.9rem',
                    }}
                >
                    <div>
                        <strong
                            style={{
                                fontSize: '2.85rem',
                                fontWeight: 800,
                                letterSpacing: '-0.04em',
                                lineHeight: 1,
                                color: '#F5F5F7',
                            }}
                        >
                            {bac.toFixed(2)}
                        </strong>
                        <span style={{ marginLeft: '0.35rem', fontSize: '0.9rem', fontWeight: 600, color: '#8E8E93' }}>
                            g/L
                        </span>
                    </div>

                    <span style={{ fontSize: '0.8rem', color: '#8E8E93', fontWeight: 500 }}>{soberText}</span>
                </div>

                {/* 24 tacche verticali */}
                <div
                    style={{
                        display: 'grid',
                        gridTemplateColumns: `repeat(${totalSegments}, 1fr)`,
                        gap: '4px',
                        height: '32px',
                        alignItems: 'center',
                    }}
                >
                    {Array.from({ length: totalSegments }).map((_, idx) => {
                        const isLit = idx < activeSegments
                        const segRatio = idx / totalSegments
                        const segColor =
                            segRatio >= 0.7 ? '#FF453A' : segRatio >= 0.45 ? '#FF9F0A' : '#30D158'

                        return (
                            <span
                                key={idx}
                                style={{
                                    height: '100%',
                                    borderRadius: '4px',
                                    backgroundColor: isLit ? segColor : 'rgba(255, 255, 255, 0.08)',
                                    boxShadow: isLit ? `0 0 8px ${segColor}55` : 'none',
                                    transition: 'background-color 0.25s ease',
                                }}
                            />
                        )
                    })}
                </div>

                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        marginTop: '0.45rem',
                        fontSize: '0.68rem',
                        fontWeight: 600,
                        color: '#636366',
                    }}
                >
                    <span>0.0</span>
                    <span>0.5</span>
                    <span>1.0</span>
                    <span>1.5</span>
                    <span>2.0+</span>
                </div>
            </div>

            {/* =====================================================================
          OPZIONE C: TELEMETRIA + CURVA ANDAMENTO (SPARKLINE)
      ===================================================================== */}
            <div style={{ ...cardStyle, paddingBottom: 0, overflow: 'hidden' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={badgeTagStyle}>Opzione C · Curva Andamento</span>
                    <span
                        style={{
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            color: status.color,
                            backgroundColor: status.glow,
                            padding: '0.22rem 0.6rem',
                            borderRadius: '999px',
                        }}
                    >
                        {status.label}
                    </span>
                </div>

                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
                    <div>
                        <strong
                            style={{
                                fontSize: '2.95rem',
                                fontWeight: 800,
                                letterSpacing: '-0.04em',
                                lineHeight: 1,
                                color: '#F5F5F7',
                            }}
                        >
                            {bac.toFixed(2)}
                        </strong>
                        <span style={{ marginLeft: '0.35rem', fontSize: '0.9rem', fontWeight: 600, color: '#8E8E93' }}>
                            g/L
                        </span>
                    </div>

                    <span style={{ fontSize: '0.82rem', color: '#8E8E93', fontWeight: 500 }}>{soberText}</span>
                </div>

                <div style={{ margin: '0.85rem -1.25rem 0', height: sparkHeight }}>
                    <svg
                        viewBox={`0 0 ${sparkWidth} ${sparkHeight}`}
                        preserveAspectRatio="none"
                        style={{ width: '100%', height: '100%', display: 'block' }}
                    >
                        <defs>
                            <linearGradient id="bacSparkGrad" x1="0" y1="0" x2="0" y2="1">
                                <stop offset="0%" stopColor={status.color} stopOpacity="0.32" />
                                <stop offset="100%" stopColor={status.color} stopOpacity="0.0" />
                            </linearGradient>
                        </defs>

                        <path d={areaPath} fill="url(#bacSparkGrad)" />
                        <path
                            d={linePath}
                            fill="none"
                            stroke={status.color}
                            strokeWidth="2.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        />
                        {lastCoord && (
                            <circle
                                cx={lastCoord.x}
                                cy={lastCoord.y}
                                r="4.5"
                                fill={status.color}
                                stroke="#111113"
                                strokeWidth="2"
                            />
                        )}
                    </svg>
                </div>
            </div>
        </div>
    )
}