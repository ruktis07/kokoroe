import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdmin } from '@/lib/auth'
import { getPickupItem } from '@/lib/pickup-item'

export async function GET() {
  try {
    await requireAdmin()
    const pickupItem = await getPickupItem()

    const [members, confirms] = await Promise.all([
      prisma.member.findMany({
        where: { role: 'user', team: { not: null } },
        select: { id: true, name: true, team: true, username: true },
        orderBy: [{ team: 'asc' }, { name: 'asc' }],
      }),
      pickupItem
        ? prisma.pickupConfirm.findMany({
            where: { itemId: pickupItem.id },
            select: {
              memberId: true,
              confirmedAt: true,
              goalAchieved: true,
            },
          })
        : Promise.resolve(
            [] as { memberId: number; confirmedAt: Date; goalAchieved: boolean | null }[]
          ),
    ])

    const confirmByMember = new Map(
      confirms.map((c) => [c.memberId, c])
    )

    return NextResponse.json({
      pickup_item: pickupItem,
      confirms: members.map((m) => {
        const row = confirmByMember.get(m.id) ?? null
        return {
          member_id: m.id,
          member_name: m.name,
          member_team: m.team,
          member_username: m.username,
          confirmed: row != null,
          confirmed_at: row?.confirmedAt ?? null,
          goal_achieved: row?.goalAchieved ?? null,
        }
      }),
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
