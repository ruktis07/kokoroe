import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth'
import { buildPickupActionPdf } from '@/lib/pickup-action-pdf'

export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  try {
    await requireAdmin()

    const yearMonth =
      request.nextUrl.searchParams.get('year_month') ||
      new Date().toISOString().slice(0, 7)

    if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
      return NextResponse.json({ error: '年月の形式が不正です' }, { status: 400 })
    }

    const pdf = await buildPickupActionPdf(yearMonth)

    return new NextResponse(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="pickup_actions_${yearMonth}.pdf"`,
        'Content-Length': String(pdf.length),
      },
    })
  } catch (error: any) {
    console.error('export-pickup-action-pdf:', error)
    if (error.message === '認証が必要です' || error.message === '管理者権限が必要です') {
      return NextResponse.json(
        { error: error.message },
        { status: error.message.includes('管理者') ? 403 : 401 }
      )
    }
    return NextResponse.json(
      { error: error?.message || 'PDF出力に失敗しました' },
      { status: 500 }
    )
  }
}
