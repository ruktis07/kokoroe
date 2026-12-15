import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdmin } from '@/lib/auth'
import { getPickupItem } from '@/lib/pickup-item'

function csvCell(value: string | number | null | undefined): string {
  const s = value == null ? '' : String(value)
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`
  }
  return s
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin()

    const yearMonth =
      request.nextUrl.searchParams.get('year_month') ||
      new Date().toISOString().slice(0, 7)

    const [members, plans, pickupItem] = await Promise.all([
      prisma.member.findMany({
        where: { role: 'user', team: { not: null } },
        select: { id: true, name: true, team: true, username: true },
        orderBy: [{ team: 'asc' }, { name: 'asc' }],
      }),
      prisma.pickupActionPlan.findMany({
        where: { yearMonth },
        include: {
          item: {
            select: {
              displayOrder: true,
              majorCategory: true,
              minorCategory: true,
            },
          },
        },
      }),
      getPickupItem(),
    ])

    const confirms = pickupItem
      ? await prisma.pickupConfirm.findMany({
          where: { itemId: pickupItem.id },
          select: { memberId: true, confirmedAt: true, goalAchieved: true },
        })
      : []

    const planByMember = new Map(plans.map((p) => [p.memberId, p]))
    const confirmByMember = new Map(confirms.map((c) => [c.memberId, c]))

    let csv = '\uFEFF'
    csv +=
      '年月,チーム,氏名,社員番号,入力状況,月次確認,目標達成,ピックアップ番号,大項目,中項目,取り組み内容,更新日時\n'

    for (const member of members) {
      const plan = planByMember.get(member.id)
      const confirm = confirmByMember.get(member.id)
      const filled = !!(plan && plan.actionText.trim().length > 0)
      const itemOrder = plan?.item.displayOrder ?? pickupItem?.display_order ?? ''
      const major = plan?.item.majorCategory ?? pickupItem?.major_category ?? ''
      const minor = plan?.item.minorCategory ?? pickupItem?.minor_category ?? ''
      const updatedAt = plan?.updatedAt
        ? new Date(plan.updatedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })
        : ''
      const goalLabel =
        confirm?.goalAchieved === true
          ? '達成'
          : confirm?.goalAchieved === false
            ? '未達成'
            : '未選択'

      csv += [
        csvCell(yearMonth),
        csvCell(member.team || ''),
        csvCell(member.name),
        csvCell(member.username),
        csvCell(filled ? '入力済' : '未入力'),
        csvCell(confirm ? '確認済' : '未確認'),
        csvCell(goalLabel),
        csvCell(itemOrder),
        csvCell(major),
        csvCell(minor),
        csvCell(filled ? plan!.actionText : ''),
        csvCell(updatedAt),
      ].join(',')
      csv += '\n'
    }

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="pickup_actions_${yearMonth}.csv"`,
      },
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
