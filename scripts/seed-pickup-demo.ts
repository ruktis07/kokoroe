/**
 * ピックアップ＋月次デモ用テストデータ投入
 * - 2026-06〜2026-10 の全項目・チーム内相互評価を投入
 * - 各月でチーム間調整（OthersScoreAdjustment）を実行
 * - 取り組み内容 / 月次確認 / ピックアップ設定
 *
 * 実行: npx tsx scripts/seed-pickup-demo.ts
 */
import { PrismaClient } from '@prisma/client'
import { PICKUP_ITEM_SETTING_KEY } from '../lib/pickup-item'

const prisma = new PrismaClient()

const TARGET_MONTHS = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10'] as const

function clampScore(n: number): number {
  return Math.max(1, Math.min(10, Math.round(n)))
}

/** 月インデックスとメンバーで傾向のある点数を作る（グラフが見やすいように） */
function scoreFor(
  monthIndex: number,
  evaluatorId: number,
  evaluatedId: number,
  itemDisplayOrder: number,
  isSelf: boolean
): number {
  const pattern = evaluatedId % 3
  let base: number
  if (pattern === 0) base = 5 + monthIndex * 0.7 // 上昇
  else if (pattern === 1) base = 7 // 横ばい
  else base = 9 - monthIndex * 0.6 // 低下

  // 項目・評価者で少しばらつかせる
  base += ((itemDisplayOrder % 5) - 2) * 0.15
  base += ((evaluatorId + evaluatedId) % 3) * 0.2
  if (isSelf) base += 0.3
  return clampScore(base)
}

async function normalizeMonth(yearMonth: string): Promise<number> {
  const evaluations = await prisma.evaluation.findMany({
    where: { yearMonth },
    include: {
      evaluated: {
        select: { team: true, role: true },
      },
    },
  })

  const userEvaluations = evaluations.filter(
    (ev) => ev.evaluated.role === 'user' && ev.evaluated.team != null
  )
  if (userEvaluations.length === 0) return 0

  const memberItemScores = new Map<string, number[]>()
  userEvaluations.forEach((ev) => {
    if (ev.evaluatorId === ev.evaluatedId) return
    const key = `${ev.evaluatedId}_${ev.itemId}`
    if (!memberItemScores.has(key)) memberItemScores.set(key, [])
    memberItemScores.get(key)!.push(ev.score)
  })

  const rawAvgByMemberItem = new Map<string, number>()
  memberItemScores.forEach((scores, key) => {
    rawAvgByMemberItem.set(key, scores.reduce((a, b) => a + b, 0) / scores.length)
  })

  const itemScores = new Map<number, number[]>()
  userEvaluations.forEach((ev) => {
    if (ev.evaluatorId === ev.evaluatedId) return
    if (!itemScores.has(ev.itemId)) itemScores.set(ev.itemId, [])
    itemScores.get(ev.itemId)!.push(ev.score)
  })

  const overallAvgByItem = new Map<number, number>()
  itemScores.forEach((scores, itemId) => {
    overallAvgByItem.set(itemId, scores.reduce((a, b) => a + b, 0) / scores.length)
  })

  const teamItemScores = new Map<string, number[]>()
  userEvaluations.forEach((ev) => {
    if (ev.evaluatorId === ev.evaluatedId || !ev.evaluated.team) return
    const key = `${ev.itemId}_${ev.evaluated.team}`
    if (!teamItemScores.has(key)) teamItemScores.set(key, [])
    teamItemScores.get(key)!.push(ev.score)
  })

  const teamAvgByItem = new Map<string, number>()
  teamItemScores.forEach((scores, key) => {
    teamAvgByItem.set(key, scores.reduce((a, b) => a + b, 0) / scores.length)
  })

  const memberTeamMap = new Map<number, string>()
  userEvaluations.forEach((ev) => {
    if (ev.evaluated.team && !memberTeamMap.has(ev.evaluatedId)) {
      memberTeamMap.set(ev.evaluatedId, ev.evaluated.team)
    }
  })

  const toUpsert: { memberId: number; itemId: number; adjustedScore: number }[] = []
  rawAvgByMemberItem.forEach((rawAvg, key) => {
    const [memberIdStr, itemIdStr] = key.split('_')
    const memberId = parseInt(memberIdStr, 10)
    const itemId = parseInt(itemIdStr, 10)
    const memberTeam = memberTeamMap.get(memberId)
    if (!memberTeam) return
    const overallAvg = overallAvgByItem.get(itemId)
    const teamAvg = teamAvgByItem.get(`${itemId}_${memberTeam}`)
    if (overallAvg == null || teamAvg == null) return
    const diff = overallAvg - teamAvg
    const adjustedScore = Math.round((rawAvg + diff) * 10) / 10
    toUpsert.push({
      memberId,
      itemId,
      adjustedScore: Math.max(0, Math.min(10, adjustedScore)),
    })
  })

  if (toUpsert.length === 0) return 0

  const memberIds = toUpsert.map((u) => u.memberId)
  const itemIds = toUpsert.map((u) => u.itemId)
  const adjustedScores = toUpsert.map((u) => u.adjustedScore)

  await prisma.$executeRaw`
    INSERT INTO others_score_adjustments (
      member_id, item_id, year_month, adjusted_score, created_at, updated_at
    )
    SELECT
      t.member_id,
      t.item_id,
      ${yearMonth}::varchar,
      t.adjusted_score,
      NOW(),
      NOW()
    FROM UNNEST(
      ${memberIds}::int[],
      ${itemIds}::int[],
      ${adjustedScores}::double precision[]
    ) AS t(member_id, item_id, adjusted_score)
    ON CONFLICT (member_id, item_id, year_month)
    DO UPDATE SET
      adjusted_score = EXCLUDED.adjusted_score,
      updated_at = NOW()
  `

  return toUpsert.length
}

async function main() {
  const members = await prisma.member.findMany({
    where: { role: 'user', team: { not: null } },
    select: { id: true, name: true, team: true, username: true },
    orderBy: [{ team: 'asc' }, { name: 'asc' }],
  })
  if (members.length === 0) {
    throw new Error('メンバーがいません。先に npm run db:seed を実行してください。')
  }

  const items = await prisma.evaluationItem.findMany({
    orderBy: { displayOrder: 'asc' },
  })
  if (items.length === 0) {
    throw new Error('評価項目がありません。')
  }

  const pickupItem = items.find((i) => i.displayOrder === 24) ?? items[0]

  await prisma.appSetting.upsert({
    where: { key: PICKUP_ITEM_SETTING_KEY },
    create: { key: PICKUP_ITEM_SETTING_KEY, value: String(pickupItem.id) },
    update: { value: String(pickupItem.id) },
  })
  console.log(
    `ピックアップ設定: ${pickupItem.displayOrder}番 ${pickupItem.majorCategory} / ${pickupItem.minorCategory}`
  )
  console.log(`対象年月: ${TARGET_MONTHS.join(', ')}`)
  console.log(`メンバー ${members.length} 名 / 項目 ${items.length} 件`)

  // 評価期間
  for (const ym of TARGET_MONTHS) {
    const [y, m] = ym.split('-').map(Number)
    const start = `${ym}-01`
    const lastDay = new Date(y, m, 0).getDate()
    const end = `${ym}-${String(lastDay).padStart(2, '0')}`
    await prisma.evaluationPeriod.upsert({
      where: { yearMonth: ym },
      create: {
        yearMonth: ym,
        startDate: start,
        endDate: end,
        isActive: ym === '2026-10',
      },
      update: {
        startDate: start,
        endDate: end,
        isActive: ym === '2026-10',
      },
    })
  }
  console.log('評価期間: 投入/更新しました')

  const byTeam = new Map<string, typeof members>()
  for (const m of members) {
    const t = m.team!
    if (!byTeam.has(t)) byTeam.set(t, [])
    byTeam.get(t)!.push(m)
  }

  // 既存の対象月データを消してから入れ直す（部分投入の残りを避ける）
  await prisma.evaluation.deleteMany({
    where: { yearMonth: { in: [...TARGET_MONTHS] } },
  })
  await prisma.othersScoreAdjustment.deleteMany({
    where: { yearMonth: { in: [...TARGET_MONTHS] } },
  })
  console.log('対象月の既存評価・調整を削除しました')

  let evalCount = 0
  const BATCH = 500

  for (let mi = 0; mi < TARGET_MONTHS.length; mi++) {
    const ym = TARGET_MONTHS[mi]
    console.log(`評価投入中: ${ym} ...`)
    const rows: {
      evaluatorId: number
      evaluatedId: number
      itemId: number
      score: number
      yearMonth: string
    }[] = []

    for (const [, teamMembers] of byTeam) {
      for (const evaluator of teamMembers) {
        for (const evaluated of teamMembers) {
          for (const item of items) {
            rows.push({
              evaluatorId: evaluator.id,
              evaluatedId: evaluated.id,
              itemId: item.id,
              score: scoreFor(
                mi,
                evaluator.id,
                evaluated.id,
                item.displayOrder,
                evaluator.id === evaluated.id
              ),
              yearMonth: ym,
            })
          }
        }
      }
    }

    for (let i = 0; i < rows.length; i += BATCH) {
      const chunk = rows.slice(i, i + BATCH)
      await prisma.evaluation.createMany({ data: chunk })
      evalCount += chunk.length
    }
    console.log(`  ${ym}: ${rows.length} 件`)
  }
  console.log(`評価データ合計: ${evalCount} 件`)

  // 各月チーム間調整
  for (const ym of TARGET_MONTHS) {
    const count = await normalizeMonth(ym)
    console.log(`チーム間調整 ${ym}: ${count} 件`)
  }

  // 取り組み内容（10月）
  const baseMonth = '2026-10'
  const sampleActions = [
    '毎朝の挨拶を自分から行い、周囲の様子を見て声をかける',
    '掃除の時間は手を止めず、最後まで丁寧にやり切る',
    'ラジオ体操で大きな声と動きを意識する',
    '決められたルールを省略せず、毎回同じ基準で実行する',
    '週間の振り返りノートに具体行動を1つ書いて翌日実行する',
    'チーム内で気づいた改善点をその日のうちに共有する',
    '遅刻・提出遅れをゼロにし、予定より早めに動く',
    '「あとで」を減らし、頼まれたことはその場で着手する',
  ]

  await prisma.pickupActionPlan.deleteMany({ where: { yearMonth: baseMonth } })
  let planCount = 0
  for (let i = 0; i < members.length; i++) {
    if (i % 10 === 3 || i % 10 === 7) continue
    const member = members[i]
    const actionText = sampleActions[i % sampleActions.length]
    await prisma.pickupActionPlan.create({
      data: {
        memberId: member.id,
        itemId: pickupItem.id,
        yearMonth: baseMonth,
        actionText,
      },
    })
    planCount++
  }
  console.log(`取り組み内容: ${planCount} / ${members.length} 名（年月 ${baseMonth}）`)

  // 月次確認＋目標達成
  let confirmCount = 0
  let goalSetCount = 0
  await prisma.pickupConfirm.deleteMany({ where: { itemId: pickupItem.id } })
  for (let i = 0; i < members.length; i++) {
    if (i % 5 === 1 || i % 5 === 4) continue
    const goalAchieved = i % 3 === 0 ? true : i % 3 === 1 ? false : null
    await prisma.pickupConfirm.create({
      data: {
        memberId: members[i].id,
        itemId: pickupItem.id,
        confirmedAt: new Date(Date.now() - i * 3600_000),
        goalAchieved,
      },
    })
    confirmCount++
    if (goalAchieved != null) goalSetCount++
  }
  console.log(`月次確認: ${confirmCount} / ${members.length} 名（目標達成選択 ${goalSetCount} 名）`)

  console.log('')
  console.log('完了。')
  console.log(`月次タブで ${TARGET_MONTHS.join(', ')} の総合平均・項目別推移を確認できます。`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
