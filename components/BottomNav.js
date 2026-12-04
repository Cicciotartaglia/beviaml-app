'use client';

import { usePathname, useRouter } from 'next/navigation';

export default function BottomNav({ showVacanza = true }) {
    const pathname = usePathname();
    const router = useRouter();

    const items = [
        { label: 'Home', path: '/home', icon: '🍺' },
        { label: 'Gruppo', path: '/group', icon: '👥' },
        ...(showVacanza ? [{ label: 'Vacanza', path: '/vacanza', icon: '🏆' }] : []),
    ];

    return (
        <nav
            style={{
                position: 'fixed',
                bottom: 0,
                left: 0,
                right: 0,
                zIndex: 50,
                backgroundColor: 'rgba(12, 12, 12, 0.94)',
                backdropFilter: 'blur(12px)',
                WebkitBackdropFilter: 'blur(12px)',
                borderTop: '1px solid #222',
                paddingBottom: 'env(safe-area-inset-bottom, 0px)',
            }}
        >
            <div
                style={{
                    maxWidth: '520px',
                    margin: '0 auto',
                    display: 'grid',
                    gridTemplateColumns: `repeat(${items.length}, 1fr)`,
                    height: '58px',
                }}
            >
                {items.map((item) => {
                    const isActive = pathname === item.path;
                    return (
                        <button
                            key={item.path}
                            type="button"
                            onClick={() => {
                                if (!isActive) router.push(item.path);
                            }}
                            style={{
                                background: 'none',
                                border: 'none',
                                color: isActive ? '#ffffff' : '#777777',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '2px',
                                fontSize: '0.72rem',
                                fontWeight: isActive ? 700 : 500,
                                cursor: 'pointer',
                                position: 'relative',
                            }}
                        >
                            {isActive && (
                                <span
                                    style={{
                                        position: 'absolute',
                                        top: 0,
                                        width: '28px',
                                        height: '2.5px',
                                        borderRadius: '0 0 3px 3px',
                                        backgroundColor: '#ffffff',
                                    }}
                                />
                            )}
                            <span style={{ fontSize: '1.15rem', lineHeight: 1 }}>{item.icon}</span>
                            <span>{item.label}</span>
                        </button>
                    );
                })}
            </div>
        </nav>
    );
}