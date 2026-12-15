import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdmin } from '@/lib/auth'
import { getPickupItem } from '@/lib/pickup-item'

export async function GET(request: NextRequest) {
  try {
    await requireAdmin()

    const yearMonth =
      request.nextUrl.searchParams.get('year_month') ||
      new Date().toISOString().slice(0, 7)

    const [plans, pickupItem] = await Promise.all([
      prisma.pickupActionPlan.findMany({
        where: { yearMonth },
        include: {
          member: {
            select: { id: true, name: true, team: true, role: true, username: true },
          },
          item: {
            select: {
              id: true,
              majorCategory: true,
              minorCategory: true,
              displayOrder: true,
            },
          },
        },
        orderBy: [{ member: { team: 'asc' } }, { member: { name: 'asc' } }],
      }),
      getPickupItem(),
    ])

    return NextResponse.json({
      year_month: yearMonth,
      pickup_item: pickupItem,
      plans: plans.map((p) => ({
        id: p.id,
        member_id: p.memberId,
        member_name: p.member.name,
        member_team: p.member.team,
        member_username: p.member.username,
        item_id: p.itemId,
        display_order: p.item.displayOrder,
        major_category: p.item.majorCategory,
        minor_category: p.item.minorCategory,
        action_text: p.actionText,
        year_month: p.yearMonth,
        updated_at: p.updatedAt,
        is_filled: p.actionText.trim().length > 0,
      })),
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
