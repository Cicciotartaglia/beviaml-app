import { NextResponse } from 'next/server'
import { supabaseAdmin } from '../../../lib/supabaseAdmin'

export async function GET(request) {
    const authHeader =
        request.headers.get('authorization')

    if (
        authHeader !==
        `Bearer ${process.env.CRON_SECRET}`
    ) {
        return NextResponse.json(
            { error: 'Non autorizzato' },
            { status: 401 }
        )
    }

    try {

        // ================================================================
        // KEEP ALIVE 1
        // Equivalente a:
        //
        // insert into keep_alive default values;
        // ================================================================

        const {
            error: insertError
        } =
            await supabaseAdmin
                .from('keep_alive')
                .insert({})

        if (insertError) {
            throw insertError
        }


        // ================================================================
        // KEEP ALIVE 2
        // Equivalente a:
        //
        // select *
        // from keep_alive
        // order by created_at desc
        // limit 10;
        // ================================================================

        const {
            data: recentRows,
            error: selectError
        } =
            await supabaseAdmin
                .from('keep_alive')
                .select('*')
                .order(
                    'created_at',
                    { ascending: false }
                )
                .limit(10)

        if (selectError) {
            throw selectError
        }


        // ================================================================
        // KEEP ALIVE 3
        // Elimina le righe più vecchie di 30 giorni
        // ================================================================

        const thirtyDaysAgo =
            new Date(
                Date.now() -
                30 * 24 * 60 * 60 * 1000
            ).toISOString()

        const {
            error: deleteError
        } =
            await supabaseAdmin
                .from('keep_alive')
                .delete()
                .lt(
                    'created_at',
                    thirtyDaysAgo
                )

        if (deleteError) {
            throw deleteError
        }


        // ================================================================
        // RISULTATO
        // ================================================================

        return NextResponse.json({
            success: true,
            message:
                'Keep alive completato',
            recentRows:
                recentRows?.length || 0
        })

    } catch (error) {
        console.error(
            'Errore keep alive:',
            error
        )

        return NextResponse.json(
            {
                success: false,
                error:
                    error.message ||
                    'Errore keep alive'
            },
            {
                status: 500
            }
        )
    }
}