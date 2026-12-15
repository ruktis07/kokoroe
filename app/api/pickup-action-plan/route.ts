import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuth } from '@/lib/auth'
import { getResultsDisplayYearMonth } from '@/lib/evaluation-period'
import { getAdjustedYearMonths } from '@/lib/adjusted-year-months'
import { getPickupItem } from '@/lib/pickup-item'

/** 取り組み内容の紐づけ年月（結果表示月 → なければ直近の調整済み月） */
async function resolveActionYearMonth(): Promise<string | null> {
  const fromPeriod = await getResultsDisplayYearMonth()
  if (fromPeriod) return fromPeriod
  const adjusted = await getAdjustedYearMonths()
  return adjusted[0] ?? null
}

export async function GET() {
  try {
    const currentUser = await requireAuth()
    const pickupItem = await getPickupItem()
    const yearMonth = await resolveActionYearMonth()

    if (yearMonth == null) {
      return NextResponse.json({
        year_month: null,
        pickup_item: pickupItem,
        action_text: '',
        is_filled: false,
      })
    }

    const plan = await prisma.pickupActionPlan.findUnique({
      where: {
        memberId_yearMonth: {
          memberId: currentUser.id,
          yearMonth,
        },
      },
    })

    const actionText = plan?.actionText?.trim() ?? ''
    return NextResponse.json({
      year_month: yearMonth,
      pickup_item: pickupItem,
      action_text: actionText,
      is_filled: actionText.length > 0,
    })
  } catch (error: any) {
    if (error.message === '認証が必要です') {
      return NextResponse.json({ error: error.message }, { status: 401 })
    }
    return NextResponse.json({ error: 'エラーが発生しました' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const currentUser = await requireAuth()
    const yearMonth = await resolveActionYearMonth()
    if (yearMonth == null) {
      return NextResponse.json(
        { error: '取り組み内容を保存できる年月がありません。月次結果が表示される状態で再度お試しください。' },
        { status: 400 }
      )
    }

    const pickupItem = await getPickupItem()
    if (!pickupItem) {
      return NextResponse.json(
        { error: 'ピックアップ項目が設定されていません。管理者に設定を依頼してください。' },
        { status: 400 }
      )
    }

    const body = await request.json()
    const actionText = typeof body?.action_text === 'string' ? body.action_text.trim() : ''

    if (actionText.length === 0) {
      await prisma.pickupActionPlan.deleteMany({
        where: {
          memberId: currentUser.id,
          yearMonth,
        },
      })
      return NextResponse.json({
        success: true,
        year_month: yearMonth,
        pickup_item: pickupItem,
        action_text: '',
        is_filled: false,
      })
    }

    if (actionText.length > 2000) {
      return NextResponse.json(
        { error: '取り組み内容は2000文字以内で入力してください' },
        { status: 400 }
      )
    }

    const plan = await prisma.pickupActionPlan.upsert({
      where: {
        memberId_yearMonth: {
          memberId: currentUser.id,
          yearMonth,
        },
      },
      create: {
        memberId: currentUser.id,
        itemId: pickupItem.id,
        yearMonth,
        actionText,
      },
      update: {
        itemId: pickupItem.id,
        actionText,
      },
    })

    return NextResponse.json({
      success: true,
      year_month: yearMonth,
      pickup_item: pickupItem,
      action_text: plan.actionText,
      is_filled: true,
    })
  } catch (error: any) {
    if (error.message === '認証が必要です') {
      return NextResponse.json({ error: error.message }, { status: 401 })
    }
    return NextResponse.json({ error: '取り組み内容の保存に失敗しました' }, { status: 500 })
  }
}
