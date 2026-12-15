import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAuth } from '@/lib/auth'
import { getPickupItem } from '@/lib/pickup-item'

export async function GET() {
  try {
    const currentUser = await requireAuth()
    const pickupItem = await getPickupItem()
    if (!pickupItem) {
      return NextResponse.json({
        pickup_item: null,
        confirmed: false,
        confirmed_at: null,
        goal_achieved: null,
      })
    }

    const confirm = await prisma.pickupConfirm.findUnique({
      where: {
        memberId_itemId: {
          memberId: currentUser.id,
          itemId: pickupItem.id,
        },
      },
    })

    return NextResponse.json({
      pickup_item: pickupItem,
      confirmed: !!confirm,
      confirmed_at: confirm?.confirmedAt ?? null,
      goal_achieved: confirm?.goalAchieved ?? null,
    })
  } catch (error: any) {
    if (error.message === '認証が必要です') {
      return NextResponse.json({ error: error.message }, { status: 401 })
    }
    return NextResponse.json({ error: 'エラーが発生しました' }, { status: 500 })
  }
}

export async function POST() {
  try {
    const currentUser = await requireAuth()
    if (currentUser.role === 'admin') {
      return NextResponse.json({
        success: true,
        confirmed: true,
        confirmed_at: new Date().toISOString(),
        goal_achieved: null,
        skipped: true,
      })
    }

    const pickupItem = await getPickupItem()
    if (!pickupItem) {
      return NextResponse.json(
        { error: 'ピックアップ項目が設定されていません' },
        { status: 400 }
      )
    }

    const confirm = await prisma.pickupConfirm.upsert({
      where: {
        memberId_itemId: {
          memberId: currentUser.id,
          itemId: pickupItem.id,
        },
      },
      create: {
        memberId: currentUser.id,
        itemId: pickupItem.id,
      },
      update: {
        confirmedAt: new Date(),
      },
    })

    return NextResponse.json({
      success: true,
      confirmed: true,
      confirmed_at: confirm.confirmedAt,
      goal_achieved: confirm.goalAchieved ?? null,
      pickup_item: pickupItem,
    })
  } catch (error: any) {
    if (error.message === '認証が必要です') {
      return NextResponse.json({ error: error.message }, { status: 401 })
    }
    return NextResponse.json({ error: '確認の保存に失敗しました' }, { status: 500 })
  }
}

/** 目標達成の可否を保存（未確認なら同時に確認済みにする） */
export async function PUT(request: NextRequest) {
  try {
    const currentUser = await requireAuth()
    if (currentUser.role === 'admin') {
      return NextResponse.json({
        success: true,
        confirmed: true,
        confirmed_at: new Date().toISOString(),
        goal_achieved: null,
        skipped: true,
      })
    }

    const pickupItem = await getPickupItem()
    if (!pickupItem) {
      return NextResponse.json(
        { error: 'ピックアップ項目が設定されていません' },
        { status: 400 }
      )
    }

    const body = await request.json().catch(() => ({}))
    if (typeof body?.goal_achieved !== 'boolean') {
      return NextResponse.json(
        { error: 'goal_achieved は true / false で指定してください' },
        { status: 400 }
      )
    }
    const goalAchieved = body.goal_achieved as boolean

    const confirm = await prisma.pickupConfirm.upsert({
      where: {
        memberId_itemId: {
          memberId: currentUser.id,
          itemId: pickupItem.id,
        },
      },
      create: {
        memberId: currentUser.id,
        itemId: pickupItem.id,
        goalAchieved,
      },
      update: {
        goalAchieved,
        confirmedAt: new Date(),
      },
    })

    return NextResponse.json({
      success: true,
      confirmed: true,
      confirmed_at: confirm.confirmedAt,
      goal_achieved: confirm.goalAchieved ?? null,
      pickup_item: pickupItem,
    })
  } catch (error: any) {
    if (error.message === '認証が必要です') {
      return NextResponse.json({ error: error.message }, { status: 401 })
    }
    return NextResponse.json({ error: '目標達成の保存に失敗しました' }, { status: 500 })
  }
}
