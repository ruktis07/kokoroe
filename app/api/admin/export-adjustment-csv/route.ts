import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdmin } from '@/lib/auth'

function csvCell(value: string | number | null | undefined): string {
  if (value == null || value === '') return ''
  const s = String(value)
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`
  return s
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function mean(scores: number[]): number | null {
  if (scores.length === 0) return null
  return scores.reduce((a, b) => a + b, 0) / scores.length
}

/**
 * チーム間調整の内訳を、評価項目全体の平均としてCSV出力する。
 * ①チーム全項目平均 ②全員全項目平均 ③被評価者全項目平均
 * ④差(①−②) ⑤調整後(③−④)
 */
export async function GET(request: NextRequest) {
  try {
    await requireAdmin()

    const searchParams = request.nextUrl.searchParams
    const yearMonth = searchParams.get('year_month') || new Date().toISOString().slice(0, 7)

    const evaluations = await prisma.evaluation.findMany({
      where: { yearMonth },
      include: {
        evaluated: {
          select: {
            id: true,
            name: true,
            team: true,
            role: true,
          },
        },
      },
    })

    // 自己評価除外・一般ユーザーのみ（チーム間調整と同じ条件）
    const othersEvals = evaluations.filter(
      (ev) =>
        ev.evaluated.role === 'user' &&
        ev.evaluated.team != null &&
        ev.evaluatorId !== ev.evaluatedId
    )

    // 被評価者ごとの全項目スコア
    const memberScores = new Map<number, number[]>()
    const memberInfo = new Map<number, { name: string; team: string }>()
    // チームごとの全項目スコア
    const teamScores = new Map<string, number[]>()
    const allScores: number[] = []

    for (const ev of othersEvals) {
      const team = ev.evaluated.team!
      allScores.push(ev.score)

      if (!memberScores.has(ev.evaluatedId)) memberScores.set(ev.evaluatedId, [])
      memberScores.get(ev.evaluatedId)!.push(ev.score)
      if (!memberInfo.has(ev.evaluatedId)) {
        memberInfo.set(ev.evaluatedId, {
          name: ev.evaluated.name,
          team,
        })
      }

      if (!teamScores.has(team)) teamScores.set(team, [])
      teamScores.get(team)!.push(ev.score)
    }

    // ② 全員の全項目合計平均
    const overallAvg = mean(allScores)
    if (overallAvg == null) {
      const csv = '\uFEFF年月,チーム,氏名,チーム平均,全員平均,被評価者平均,差,調整後平均\n'
      return new Response(csv, {
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="adjustment_${yearMonth}.csv"`,
        },
      })
    }

    // ① 各チームの全項目合計平均
    const teamAvgMap = new Map<string, number>()
    teamScores.forEach((scores, team) => {
      const avg = mean(scores)
      if (avg != null) teamAvgMap.set(team, avg)
    })

    type Row = {
      team: string
      name: string
      teamAvg: number
      overallAvg: number
      memberAvg: number
      diff: number
      adjustedAvg: number
    }

    const rows: Row[] = []
    memberScores.forEach((scores, memberId) => {
      const info = memberInfo.get(memberId)
      if (!info) return
      const memberAvg = mean(scores)
      const teamAvg = teamAvgMap.get(info.team)
      if (memberAvg == null || teamAvg == null) return

      // 表示用に先に丸め、差・調整後もその値で計算する（見た目の引き算と一致させる）
      const teamAvgR = round1(teamAvg)
      const overallAvgR = round1(overallAvg)
      const memberAvgR = round1(memberAvg)
      // ④ 差 = ①チーム平均 − ②全員平均
      const diff = round1(teamAvgR - overallAvgR)
      // ⑤ 調整後 = ③被評価者平均 − ④差
      const adjustedAvg = Math.max(0, Math.min(10, round1(memberAvgR - diff)))

      rows.push({
        team: info.team,
        name: info.name,
        teamAvg: teamAvgR,
        overallAvg: overallAvgR,
        memberAvg: memberAvgR,
        diff,
        adjustedAvg,
      })
    })

    rows.sort((a, b) => {
      const teamCmp = a.team.localeCompare(b.team)
      if (teamCmp !== 0) return teamCmp
      return a.name.localeCompare(b.name)
    })

    const header = [
      '年月',
      'チーム',
      '氏名',
      'チーム平均',
      '全員平均',
      '被評価者平均',
      '差',
      '調整後平均',
    ]

    const lines = [
      header.map(csvCell).join(','),
      ...rows.map((row) =>
        [
          yearMonth,
          row.team,
          row.name,
          row.teamAvg,
          row.overallAvg,
          row.memberAvg,
          row.diff,
          row.adjustedAvg,
        ]
          .map(csvCell)
          .join(',')
      ),
    ]

    const csv = '\uFEFF' + lines.join('\n') + '\n'

    return new Response(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="adjustment_${yearMonth}.csv"`,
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
