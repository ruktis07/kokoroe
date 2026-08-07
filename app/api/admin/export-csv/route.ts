import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdmin } from '@/lib/auth'

function csvCell(value: string | number | null | undefined): string {
  if (value == null || value === '') return ''
  const s = String(value)
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

function itemHeader(majorCategory: string, minorCategory: string): string {
  const major = majorCategory || ''
  const minor = minorCategory || ''
  if (major && minor) return `${major}／${minor}`
  return major || minor || ''
}

export async function GET(request: NextRequest) {
  try {
    await requireAdmin()

    const searchParams = request.nextUrl.searchParams
    const yearMonth = searchParams.get('year_month') || new Date().toISOString().slice(0, 7)

    const [items, evaluations] = await Promise.all([
      prisma.evaluationItem.findMany({
        orderBy: { displayOrder: 'asc' },
        select: {
          id: true,
          majorCategory: true,
          minorCategory: true,
        },
      }),
      prisma.evaluation.findMany({
        where: { yearMonth },
        include: {
          evaluator: {
            select: {
              id: true,
              name: true,
              team: true,
            },
          },
          evaluated: {
            select: {
              id: true,
              name: true,
              team: true,
            },
          },
        },
      }),
    ])

    // 評価者×被評価者ごとに、項目ID → 評点 のマップを組み立てる
    type Row = {
      evaluatorId: number
      evaluatorName: string
      evaluatorTeam: string | null
      evaluatedId: number
      evaluatedName: string
      evaluatedTeam: string | null
      scores: Map<number, number>
    }
    const rowMap = new Map<string, Row>()

    for (const ev of evaluations) {
      const key = `${ev.evaluatorId}_${ev.evaluatedId}`
      if (!rowMap.has(key)) {
        rowMap.set(key, {
          evaluatorId: ev.evaluatorId,
          evaluatorName: ev.evaluator.name,
          evaluatorTeam: ev.evaluator.team,
          evaluatedId: ev.evaluatedId,
          evaluatedName: ev.evaluated.name,
          evaluatedTeam: ev.evaluated.team,
          scores: new Map(),
        })
      }
      rowMap.get(key)!.scores.set(ev.itemId, ev.score)
    }

    const rows = Array.from(rowMap.values()).sort((a, b) => {
      const teamCmp = (a.evaluatorTeam || '').localeCompare(b.evaluatorTeam || '')
      if (teamCmp !== 0) return teamCmp
      const evaluatorCmp = a.evaluatorName.localeCompare(b.evaluatorName)
      if (evaluatorCmp !== 0) return evaluatorCmp
      const evaluatedTeamCmp = (a.evaluatedTeam || '').localeCompare(b.evaluatedTeam || '')
      if (evaluatedTeamCmp !== 0) return evaluatedTeamCmp
      return a.evaluatedName.localeCompare(b.evaluatedName)
    })

    // 採点画面と同じく、行＝評価者＋被評価者、列＝各評価項目の横持ち
    const header = [
      '評価者名',
      '評価者チーム',
      '被評価者名',
      '被評価者チーム',
      ...items.map((item) => itemHeader(item.majorCategory, item.minorCategory)),
      '年月',
    ]

    const lines = [
      header.map(csvCell).join(','),
      ...rows.map((row) =>
        [
          row.evaluatorName,
          row.evaluatorTeam || '',
          row.evaluatedName,
          row.evaluatedTeam || '',
          ...items.map((item) => {
            const score = row.scores.get(item.id)
            return score == null ? '' : score
          }),
          yearMonth,
        ]
          .map(csvCell)
          .join(',')
      ),
    ]

    const csv = '\uFEFF' + lines.join('\n') + '\n'

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="evaluations_${yearMonth}.csv"`,
      },
    })
  } catch (error: any) {
    if (error.message === '認証が必要です' || error.message === '管理者権限が必要です') {
      return NextResponse.json(
        { error: error.message },
        { status: error.message.includes('管理者') ? 403 : 401 }
      )
    }
    return NextResponse.json(
      { error: 'エラーが発生しました' },
      { status: 500 }
    )
  }
}
