import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin } from '@/lib/auth'
import { getPickupItem, setPickupItemId } from '@/lib/pickup-item'

export async function GET() {
  try {
    await requireAdmin()
    const pickupItem = await getPickupItem()
    return NextResponse.json({
      pickup_item_id: pickupItem?.id ?? null,
      pickup_item: pickupItem,
    })
  } catch (error: any) {
    if (error.message === '認証が必要です' || error.message === '管理者権限が必要です') {
      return NextResponse.json(
        { error: error.message },
        { status: error.message.includes('管理者') ? 403 : 401 }
      )
    }
    return NextResponse.json({ error: 'エラーが発生しました' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    await requireAdmin()

    const body = await request.json()
    const rawId = body?.item_id

    let itemId: number | null = null
    if (rawId != null && rawId !== '') {
      itemId = parseInt(String(rawId), 10)
      if (!Number.isFinite(itemId)) {
        return NextResponse.json({ error: '項目IDが不正です' }, { status: 400 })
      }
    }

    const pickupItem = await setPickupItemId(itemId)
    return NextResponse.json({
      success: true,
      pickup_item_id: pickupItem?.id ?? null,
      pickup_item: pickupItem,
    })
  } catch (error: any) {
    if (error.message === '認証が必要です' || error.message === '管理者権限が必要です') {
      return NextResponse.json(
        { error: error.message },
        { status: error.message.includes('管理者') ? 403 : 401 }
      )
    }
    if (error.message === '指定された評価項目が見つかりません') {
      return NextResponse.json({ error: error.message }, { status: 404 })
    }
    console.error('pickup-item PUT:', error)
    const msg = String(error?.message || '')
    if (
      msg.includes('app_settings') ||
      msg.includes('does not exist') ||
      error?.code === 'P2021'
    ) {
      return NextResponse.json(
        {
          error:
            'ピックアップ用のDBテーブルが未作成です。Supabaseで supabase/add_app_settings.sql などを実行してください。',
        },
        { status: 500 }
      )
    }
    return NextResponse.json({ error: 'ピックアップ項目の更新に失敗しました' }, { status: 500 })
  }
}
