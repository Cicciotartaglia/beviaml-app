'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '../lib/supabase';
import { TABLES, getVacationTables } from '../lib/tableNames';

export default function LoginPage() {
  const router = useRouter();

  const [sessionLoading, setSessionLoading] = useState(true);
  const [vacationName, setVacationName] = useState('');
  const [vacationSlug, setVacationSlug] = useState(null);
  const [sessionTables, setSessionTables] = useState(null);

  const [existingUsers, setExistingUsers] = useState([]);
  const [nickname, setNickname] = useState('');
  const [peso, setPeso] = useState('');
  const [altezza, setAltezza] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;

    async function loadSessionAndUsers() {
      try {
        const { data: cfg, error: cfgErr } = await supabase
          .from(TABLES.appConfig)
          .select('text_value')
          .eq('key', 'active_vacation_slug')
          .maybeSingle();

        if (!active) return;

        const slug = (cfg?.text_value || '').trim();
        if (cfgErr || !slug) {
          router.replace('/standby');
          return;
        }

        const tables = getVacationTables(slug);
        setVacationSlug(slug);
        setSessionTables(tables);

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
        ]);

        if (!active) return;

        if (vacData?.title) setVacationName(vacData.title);
        setExistingUsers(usersData || []);
      } catch (err) {
        console.error('Errore caricamento sessione e utenti:', err);
        if (active) {
          setErrorMsg('Errore nel caricamento della sessione. Ricarica la pagina.');
        }
      } finally {
        if (active) {
          setSessionLoading(false);
        }
      }
    }

    loadSessionAndUsers();
    return () => {
      active = false;
    };
  }, [router]);

  function handleSelectExistingUser(user) {
    if (!vacationSlug) return;
    localStorage.setItem('user_id', String(user.id));
    localStorage.setItem('active_vacation_slug', vacationSlug);
    router.push('/home');
  }

  async function handleCreateProfile(e) {
    e.preventDefault();
    setErrorMsg('');

    const cleanNickname = nickname.trim();
    if (!cleanNickname || !sessionTables || !vacationSlug) return;

    const alreadyExists = existingUsers.some(
      (u) => u.nickname.trim().toLowerCase() === cleanNickname.toLowerCase()
    );

    if (alreadyExists) {
      setErrorMsg('Questo nome esiste già: selezionalo dalla lista qui sopra.');
      return;
    }

    const pesoNum = parseFloat(peso);
    const altezzaNum = parseFloat(altezza);

    if (!pesoNum || pesoNum < 30 || pesoNum > 250 || !altezzaNum || altezzaNum < 120 || altezzaNum > 230) {
      setErrorMsg('Inserisci peso (30-250 kg) e altezza (120-230 cm) validi.');
      return;
    }

    setLoading(true);

    const { data: newUser, error: insertError } = await supabase
      .from(sessionTables.users)
      .insert({
        nickname: cleanNickname,
        peso_kg: pesoNum,
        altezza_cm: altezzaNum,
      })
      .select()
      .single();

    setLoading(false);

    if (insertError || !newUser) {
      setErrorMsg('Errore durante la creazione del profilo. Riprova.');
      return;
    }

    localStorage.setItem('user_id', String(newUser.id));
    localStorage.setItem('active_vacation_slug', vacationSlug);
    router.push('/home');
  }

  if (sessionLoading) {
    return (
      <main
        style={{
          minHeight: '100vh',
          backgroundColor: '#000',
          color: '#888',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: '0.9rem',
        }}
      >
        Caricamento...
      </main>
    );
  }

  return (
    <main
      style={{
        minHeight: '100vh',
        backgroundColor: '#000',
        color: '#fff',
        padding: '2.5rem 1.25rem',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <div style={{ width: '100%', maxWidth: '400px' }}>
        <div style={{ textAlign: 'center', marginBottom: '2rem' }}>
          <h1
            style={{
              fontSize: '2.4rem',
              fontWeight: 800,
              letterSpacing: '-0.03em',
              margin: 0,
            }}
          >
            Beviaml
          </h1>
          {vacationName && (
            <p
              style={{
                marginTop: '0.4rem',
                fontSize: '0.9rem',
                color: '#888',
              }}
            >
              Sessione attiva: <strong style={{ color: '#ccc' }}>{vacationName}</strong>
            </p>
          )}
        </div>

        {existingUsers.length > 0 && (
          <section
            style={{
              backgroundColor: '#111',
              border: '1px solid #222',
              borderRadius: '14px',
              padding: '1.1rem',
              marginBottom: '1.25rem',
            }}
          >
            <div
              style={{
                fontSize: '0.8rem',
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: '#888',
                marginBottom: '0.8rem',
              }}
            >
              Entra nel tuo profilo ({existingUsers.length})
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
                    backgroundColor: '#1a1a1a',
                    color: '#fff',
                    border: '1px solid #2f2f2f',
                    borderRadius: '10px',
                    padding: '0.75rem 0.8rem',
                    fontSize: '0.95rem',
                    fontWeight: 600,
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

        <section
          style={{
            backgroundColor: '#111',
            border: '1px solid #222',
            borderRadius: '14px',
            padding: '1.1rem',
          }}
        >
          <div
            style={{
              fontSize: '0.8rem',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              color: '#888',
              marginBottom: '0.8rem',
            }}
          >
            {existingUsers.length > 0 ? 'Oppure crea un nuovo profilo' : 'Crea il tuo profilo'}
          </div>

          <form onSubmit={handleCreateProfile} style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
            <div>
              <label style={{ display: 'block', fontSize: '0.85rem', color: '#bbb', marginBottom: '0.35rem' }}>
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
                  padding: '0.7rem 0.8rem',
                  fontSize: '1rem',
                  borderRadius: '10px',
                  border: '1px solid #333',
                  backgroundColor: '#1a1a1a',
                  color: '#fff',
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.65rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#bbb', marginBottom: '0.35rem' }}>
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
                    padding: '0.7rem 0.8rem',
                    fontSize: '1rem',
                    borderRadius: '10px',
                    border: '1px solid #333',
                    backgroundColor: '#1a1a1a',
                    color: '#fff',
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', color: '#bbb', marginBottom: '0.35rem' }}>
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
                    padding: '0.7rem 0.8rem',
                    fontSize: '1rem',
                    borderRadius: '10px',
                    border: '1px solid #333',
                    backgroundColor: '#1a1a1a',
                    color: '#fff',
                    boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            {errorMsg && (
              <p style={{ margin: 0, fontSize: '0.85rem', color: '#ff6b6b' }}>
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{
                width: '100%',
                marginTop: '0.2rem',
                padding: '0.8rem',
                fontSize: '1rem',
                fontWeight: 700,
                borderRadius: '10px',
                border: 'none',
                backgroundColor: '#ffffff',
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
  );
}