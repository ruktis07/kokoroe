import fs from 'fs'
import path from 'path'
import PDFDocument from 'pdfkit'
import { prisma } from '@/lib/prisma'
import { getPickupItem, type PickupItemInfo } from '@/lib/pickup-item'

type MemberRow = {
  id: number
  name: string
  team: string
  actionText: string
  /** 選択年月の目標達成記号（達成=〇 / 未達成=✓ / 未選択=空） */
  marks: Record<string, string>
}

/** 達成 */
export const MARK_UP = '〇'
/** 未達成 */
export const MARK_DOWN_OR_FLAT = '✓'

/** 1〜35 を丸数字に（テンプレの㉔など） */
export function toCircledNumber(n: number): string {
  if (n >= 1 && n <= 20) return String.fromCharCode(0x2460 + n - 1)
  if (n >= 21 && n <= 35) return String.fromCharCode(0x3251 + n - 21)
  return String(n)
}

function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [yStr, mStr] = yearMonth.split('-')
  let y = parseInt(yStr, 10)
  let m = parseInt(mStr, 10)
  if (!Number.isFinite(y) || !Number.isFinite(m)) {
    const now = new Date()
    y = now.getFullYear()
    m = now.getMonth() + 1
  }
  const total = y * 12 + (m - 1) + deltaMonths
  const yy = Math.floor(total / 12)
  const mm = (total % 12) + 1
  return `${yy}-${String(mm).padStart(2, '0')}`
}

/** 選択年月を含む直近4ヶ月（古い→新しい） */
export function getScoreYearMonths(yearMonth: string): string[] {
  return [-3, -2, -1, 0].map((d) => shiftYearMonth(yearMonth, d))
}

/** 目標達成記号: 達成=〇 / 未達成=✓ / 未選択=空 */
export function markFromGoalAchieved(goalAchieved: boolean | null | undefined): string {
  if (goalAchieved === true) return MARK_UP
  if (goalAchieved === false) return MARK_DOWN_OR_FLAT
  return ''
}

function monthLabel(yearMonth: string): string {
  const m = parseInt(yearMonth.slice(5, 7), 10)
  const zen = '０１２３４５６７８９'
  const s = String(m)
    .split('')
    .map((d) => zen[Number(d)] ?? d)
    .join('')
  return `${s}月`
}

function resolveFontPath(): string {
  const candidates = [
    path.join(process.cwd(), 'assets', 'fonts', 'NotoSansJP-Regular.otf'),
    path.join(process.cwd(), 'assets', 'fonts', 'NotoSansJP-Regular.ttf'),
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  throw new Error('日本語フォント（assets/fonts/NotoSansJP-Regular.otf）が見つかりません')
}

async function loadRows(
  yearMonth: string,
  pickupItem: PickupItemInfo | null,
  displayMonths: string[]
): Promise<MemberRow[]> {
  const members = await prisma.member.findMany({
    where: { role: 'user', team: { not: null } },
    select: { id: true, name: true, team: true },
    orderBy: [{ team: 'asc' }, { name: 'asc' }],
  })

  const [plans, confirms] = await Promise.all([
    prisma.pickupActionPlan.findMany({
      where: { yearMonth },
      select: { memberId: true, actionText: true },
    }),
    pickupItem
      ? prisma.pickupConfirm.findMany({
          where: { itemId: pickupItem.id },
          select: { memberId: true, goalAchieved: true },
        })
      : Promise.resolve([] as { memberId: number; goalAchieved: boolean | null }[]),
  ])
  const planByMember = new Map(plans.map((p) => [p.memberId, p.actionText]))
  const goalByMember = new Map(confirms.map((c) => [c.memberId, c.goalAchieved]))

  return members.map((m) => {
    const marks: Record<string, string> = {}
    for (const ym of displayMonths) {
      // 選択年月の列だけ目標達成の可否で記号を出す（他月は空）
      marks[ym] = ym === yearMonth ? markFromGoalAchieved(goalByMember.get(m.id)) : ''
    }
    return {
      id: m.id,
      name: m.name,
      team: m.team || '',
      actionText: (planByMember.get(m.id) || '').trim(),
      marks,
    }
  })
}

function drawSheet(
  doc: PDFKit.PDFDocument,
  opts: {
    fontPath: string
    title: string
    pickupLabel: string
    pickupText: string
    scoreMonths: string[]
    rows: MemberRow[]
    teams: string[]
  }
) {
  const { fontPath, title, pickupLabel, pickupText, scoreMonths, rows, teams } = opts
  const pageW = doc.page.width
  const pageH = doc.page.height
  const marginX = 28
  const marginTop = 28
  const usableW = pageW - marginX * 2

  doc.font(fontPath)

  // タイトル
  doc.fontSize(16).text(title, marginX, marginTop, { width: usableW, align: 'center' })

  // 今回の目標
  const goalY = marginTop + 28
  const goalH = 36
  const colGoalLabel = 70
  const colGoalNum = 36
  doc.rect(marginX, goalY, usableW, goalH).stroke('#333')
  doc.rect(marginX, goalY, colGoalLabel, goalH).stroke('#333')
  doc.rect(marginX + colGoalLabel, goalY, colGoalNum, goalH).stroke('#333')
  doc.fontSize(10).text('今回の目標', marginX + 4, goalY + 12, {
    width: colGoalLabel - 8,
    align: 'center',
  })
  doc.fontSize(14).text(pickupLabel, marginX + colGoalLabel, goalY + 10, {
    width: colGoalNum,
    align: 'center',
  })
  doc.fontSize(9).text(pickupText || '（ピックアップ未設定）', marginX + colGoalLabel + colGoalNum + 6, goalY + 6, {
    width: usableW - colGoalLabel - colGoalNum - 10,
    height: goalH - 10,
  })

  // 表ヘッダー
  const headerY = goalY + goalH + 10
  const colTeam = 36
  const colName = 78
  const colMonth = 42
  const colGoal = usableW - colTeam - colName - colMonth * scoreMonths.length
  const headerH = 22

  const headers = ['グループ', '氏名', ...scoreMonths.map(monthLabel), '具体的な目標']
  const widths = [colTeam, colName, ...scoreMonths.map(() => colMonth), colGoal]

  let x = marginX
  doc.rect(marginX, headerY, usableW, headerH).fillAndStroke('#1e3a5f', '#333')
  doc.fillColor('#fff').fontSize(9)
  headers.forEach((h, i) => {
    doc.text(h, x + 2, headerY + 6, { width: widths[i] - 4, align: 'center' })
    x += widths[i]
  })
  doc.fillColor('#000')

  // 罫線（縦）
  x = marginX
  for (let i = 0; i < widths.length; i++) {
    doc
      .moveTo(x, headerY)
      .lineTo(x, headerY + headerH)
      .stroke('#333')
    x += widths[i]
  }
  doc
    .moveTo(marginX + usableW, headerY)
    .lineTo(marginX + usableW, headerY + headerH)
    .stroke('#333')

  const teamRows = teams
    .map((team) => ({
      team,
      members: rows.filter((r) => r.team === team),
    }))
    .filter((g) => g.members.length > 0)

  let y = headerY + headerH
  const rowH = 20
  const bottomLimit = pageH - 24

  for (const group of teamRows) {
    for (let i = 0; i < group.members.length; i++) {
      if (y + rowH > bottomLimit) {
        doc.addPage({ layout: 'landscape', size: 'A4' })
        doc.font(fontPath)
        y = marginTop
        // 続行ヘッダー
        x = marginX
        doc.rect(marginX, y, usableW, headerH).fillAndStroke('#1e3a5f', '#333')
        doc.fillColor('#fff').fontSize(9)
        headers.forEach((h, hi) => {
          doc.text(h, x + 2, y + 6, { width: widths[hi] - 4, align: 'center' })
          x += widths[hi]
        })
        doc.fillColor('#000')
        y += headerH
      }

      const member = group.members[i]
      const bg = i % 2 === 0 ? '#ffffff' : '#f7f7f7'
      doc.rect(marginX, y, usableW, rowH).fillAndStroke(bg, '#666')

      x = marginX
      const cells = [
        i === 0 ? group.team : '',
        member.name,
        ...scoreMonths.map((ym) => member.marks[ym] || ''),
        member.actionText,
      ]
      cells.forEach((cell, ci) => {
        const isMonthCol = ci >= 2 && ci < 2 + scoreMonths.length
        const align = ci === 0 || isMonthCol ? 'center' : 'left'
        const size = ci === cells.length - 1 ? 7.5 : isMonthCol ? 12 : 9
        doc.fontSize(size).fillColor('#111').text(cell, x + 3, y + (ci === cells.length - 1 ? 4 : 4), {
          width: widths[ci] - 6,
          height: rowH - 6,
          align,
          ellipsis: true,
        })
        x += widths[ci]
      })
      y += rowH
    }
  }
}

/**
 * 心得目標達成表テンプレート相当のPDFを生成（A〜E / F〜J の2ページ構成）
 */
export async function buildPickupActionPdf(yearMonth: string): Promise<Buffer> {
  const pickupItem = await getPickupItem()
  const scoreMonths = getScoreYearMonths(yearMonth)
  const rows = await loadRows(yearMonth, pickupItem, scoreMonths)
  const fontPath = resolveFontPath()

  const pickupLabel = pickupItem ? toCircledNumber(pickupItem.display_order) : '—'
  const pickupText = pickupItem
    ? `${pickupItem.major_category} / ${pickupItem.minor_category}`
    : ''

  const teamsAE = ['A', 'B', 'C', 'D', 'E']
  const teamsFJ = ['F', 'G', 'H', 'I', 'J']

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 0,
      info: {
        Title: `心得目標達成表_${yearMonth}`,
        Author: '心得評価システム',
      },
    })
    const chunks: Buffer[] = []
    doc.on('data', (c) => chunks.push(c as Buffer))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)

    drawSheet(doc, {
      fontPath,
      title: '心得目標達成表',
      pickupLabel,
      pickupText,
      scoreMonths,
      rows,
      teams: teamsAE,
    })

    doc.addPage({ layout: 'landscape', size: 'A4' })
    drawSheet(doc, {
      fontPath,
      title: '心得目標達成表',
      pickupLabel,
      pickupText,
      scoreMonths,
      rows,
      teams: teamsFJ,
    })

    doc.end()
  })
}
