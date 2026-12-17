'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { Chart, registerables } from 'chart.js'
import { downloadCsv } from '@/lib/csv'

Chart.register(...registerables)

/** 既存 Chart を破棄して作り直す */
function createChart(
  canvas: HTMLCanvasElement,
  config: ConstructorParameters<typeof Chart>[1]
): Chart {
  const existing = Chart.getChart(canvas)
  if (existing) existing.destroy()
  return new Chart(canvas, config as never)
}

/** コンテナサイズが確定してから Chart を作る（0サイズ描画・Strict Mode 対策） */
function mountChartWhenReady(opts: {
  container: HTMLElement | null
  canvas: HTMLCanvasElement | null
  create: () => Chart | null
  instanceRef: { current: Chart | null }
}): () => void {
  const { container, canvas, create, instanceRef } = opts
  if (!container || !canvas) return () => {}

  let cancelled = false
  let ro: ResizeObserver | null = null

  const tryCreate = () => {
    if (cancelled || !canvas.isConnected) return
    const rect = container.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const chart = create()
    if (!chart) return
    instanceRef.current = chart
    requestAnimationFrame(() => {
      if (!cancelled) chart.resize()
    })
  }

  const rect = container.getBoundingClientRect()
  if (rect.width > 0 && rect.height > 0) {
    tryCreate()
  } else {
    requestAnimationFrame(tryCreate)
  }

  ro = new ResizeObserver(() => {
    if (cancelled) return
    if (instanceRef.current) {
      instanceRef.current.resize()
    } else {
      tryCreate()
    }
  })
  ro.observe(container)

  return () => {
    cancelled = true
    ro?.disconnect()
    if (instanceRef.current) {
      instanceRef.current.destroy()
      instanceRef.current = null
    } else if (canvas) {
      const existing = Chart.getChart(canvas)
      if (existing) existing.destroy()
    }
  }
}

const PERIOD_RANGE_OPTIONS = [
  { value: '3', label: '直近3ヶ月' },
  { value: '6', label: '直近6ヶ月' },
  { value: '12', label: '直近12ヶ月' },
  { value: 'all', label: '全期間' },
] as const
type PeriodRangeValue = (typeof PERIOD_RANGE_OPTIONS)[number]['value']

interface MonthlyData {
  year_month: string
  item_id: number
  major_category: string
  minor_category: string
  avg_score: number | null
  count: number
  self_score: number | null
}

interface PickupItem {
  id: number
  display_order: number
  major_category: string
  minor_category: string
}

interface MonthlyTabProps {
  isAdmin?: boolean
}

export default function MonthlyTab({ isAdmin = false }: MonthlyTabProps) {
  const [periods, setPeriods] = useState<{ year_month: string }[]>([])
  const [monthlyData, setMonthlyData] = useState<MonthlyData[]>([])
  const [pickupItem, setPickupItem] = useState<PickupItem | null>(null)
  const [pickupConfirmed, setPickupConfirmed] = useState(false)
  const [pickupConfirmedAt, setPickupConfirmedAt] = useState<string | null>(null)
  const [goalAchieved, setGoalAchieved] = useState<boolean | null>(null)
  const [savingGoal, setSavingGoal] = useState(false)
  const [actionText, setActionText] = useState('')
  const [savedActionText, setSavedActionText] = useState('')
  const [isSavingAction, setIsSavingAction] = useState(false)
  const [periodRange, setPeriodRange] = useState<PeriodRangeValue>('3')
  const [emptyMessage, setEmptyMessage] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [selectedMajor, setSelectedMajor] = useState<string>('')
  const [selectedMinorItemId, setSelectedMinorItemId] = useState<number | null>(null)
  const [showDataLog, setShowDataLog] = useState(false)

  // 表示期間で絞り込み（APIは全期間返す。デフォルト直近3ヶ月、選択で変更可能）
  const filteredPeriods = useMemo(() => {
    if (periodRange === 'all') return periods
    const n = Number(periodRange)
    return periods.slice(0, n)
  }, [periods, periodRange])
  const filteredMonthlyData = useMemo(() => {
    const set = new Set(filteredPeriods.map(p => p.year_month))
    return monthlyData.filter(d => set.has(d.year_month))
  }, [monthlyData, filteredPeriods])
  const avgChartRef = useRef<HTMLCanvasElement>(null)
  const avgChartContainerRef = useRef<HTMLDivElement>(null)
  const pickupChartRef = useRef<HTMLCanvasElement>(null)
  const pickupChartContainerRef = useRef<HTMLDivElement>(null)
  const itemsChartRef = useRef<HTMLCanvasElement>(null)
  const itemsChartContainerRef = useRef<HTMLDivElement>(null)
  const itemsChartSectionRef = useRef<HTMLDivElement>(null)
  const detailTableRef = useRef<HTMLDivElement>(null)
  const avgChartInstance = useRef<Chart | null>(null)
  const pickupChartInstance = useRef<Chart | null>(null)
  const itemsChartInstance = useRef<Chart | null>(null)

  useEffect(() => {
    loadMonthlyData()
  }, [])

  // 初回ロード時: 大項目・中項目の初期値
  useEffect(() => {
    if (monthlyData.length === 0) return
    const itemMap: Record<number, { id: number; major: string; minor: string }> = {}
    monthlyData.forEach(data => {
      if (!itemMap[data.item_id]) {
        itemMap[data.item_id] = {
          id: data.item_id,
          major: data.major_category,
          minor: data.minor_category,
        }
      }
    })
    const itemsList = Object.values(itemMap)
    if (itemsList.length === 0) return
    setSelectedMajor(prev => (prev === '' ? itemsList[0].major : prev))
    setSelectedMinorItemId(prev => (prev === null ? itemsList[0].id : prev))
  }, [monthlyData])

  // 総合平均グラフ
  useEffect(() => {
    if (filteredPeriods.length === 0 || filteredMonthlyData.length === 0) return

    const itemMap: Record<number, { othersMonths: Record<string, string>; selfMonths: Record<string, string> }> = {}
    filteredMonthlyData.forEach(data => {
      if (!itemMap[data.item_id]) {
        itemMap[data.item_id] = { othersMonths: {}, selfMonths: {} }
      }
      if (data.avg_score !== null) itemMap[data.item_id].othersMonths[data.year_month] = data.avg_score.toFixed(1)
      if (data.self_score !== null) itemMap[data.item_id].selfMonths[data.year_month] = data.self_score.toFixed(1)
    })
    const items = Object.values(itemMap)
    const order = [...filteredPeriods].reverse()
    const labels = order.map(p => p.year_month)
    const othersAvg = order.map(p => {
      const withData = items.filter(item => item.othersMonths[p.year_month])
      if (withData.length === 0) return null
      return withData.reduce((sum, item) => sum + parseFloat(item.othersMonths[p.year_month]), 0) / withData.length
    })
    const selfAvg = order.map(p => {
      const withData = items.filter(item => item.selfMonths[p.year_month])
      if (withData.length === 0) return null
      return withData.reduce((sum, item) => sum + parseFloat(item.selfMonths[p.year_month]), 0) / withData.length
    })

    if (loading) return

    return mountChartWhenReady({
      container: avgChartContainerRef.current,
      canvas: avgChartRef.current,
      instanceRef: avgChartInstance,
      create: () => {
        if (!avgChartRef.current) return null
        return createChart(avgChartRef.current, {
          type: 'line',
          data: {
            labels,
            datasets: [
              {
                label: '他者評価の平均',
                data: othersAvg,
                borderColor: 'rgb(59, 130, 246)',
                backgroundColor: 'rgba(59, 130, 246, 0.1)',
                borderWidth: 3,
                pointBackgroundColor: 'rgb(59, 130, 246)',
                pointBorderColor: '#fff',
                pointBorderWidth: 2,
                pointRadius: 6,
                pointHoverRadius: 8,
                tension: 0.3,
                fill: true,
                spanGaps: true,
              },
              {
                label: '自己評価の平均',
                data: selfAvg,
                borderColor: 'rgb(168, 85, 247)',
                backgroundColor: 'rgba(168, 85, 247, 0.1)',
                borderWidth: 3,
                pointBackgroundColor: 'rgb(168, 85, 247)',
                pointBorderColor: '#fff',
                pointBorderWidth: 2,
                pointRadius: 6,
                pointHoverRadius: 8,
                tension: 0.3,
                fill: true,
                spanGaps: true,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: {
              legend: { display: true, position: 'top' },
              tooltip: {
                callbacks: {
                  label: (ctx) =>
                    `${ctx.dataset.label}: ${ctx.parsed.y != null ? ctx.parsed.y.toFixed(1) : '-'}点`,
                },
              },
            },
            scales: {
              y: {
                beginAtZero: true,
                max: 10,
                ticks: { stepSize: 1 },
                title: { display: true, text: '評価点（10点満点）' },
              },
              x: {
                title: { display: true, text: '年月' },
                ticks: { maxRotation: 45, minRotation: 35, maxTicksLimit: 12, font: { size: 11 } },
              },
            },
          },
        })
      },
    })
  }, [filteredPeriods, filteredMonthlyData, loading])

  // 項目別推移グラフ
  useEffect(() => {
    if (filteredPeriods.length === 0 || filteredMonthlyData.length === 0) return
    if (loading) return

    const itemMap: Record<number, { id: number; major: string; minor: string; othersMonths: Record<string, string> }> = {}
    filteredMonthlyData.forEach(data => {
      if (!itemMap[data.item_id]) {
        itemMap[data.item_id] = {
          id: data.item_id,
          major: data.major_category,
          minor: data.minor_category,
          othersMonths: {},
        }
      }
      if (data.avg_score !== null) itemMap[data.item_id].othersMonths[data.year_month] = data.avg_score.toFixed(1)
    })
    const items = Object.values(itemMap)
    const order = [...filteredPeriods].reverse()
    const labels = order.map(p => p.year_month)
    const itemsToShow = selectedMinorItemId != null ? items.filter(item => item.id === selectedMinorItemId) : []
    const colors = [
      'rgb(59, 130, 246)',
      'rgb(16, 185, 129)',
      'rgb(245, 158, 11)',
      'rgb(239, 68, 68)',
      'rgb(139, 92, 246)',
      'rgb(236, 72, 153)',
      'rgb(20, 184, 166)',
    ]

    return mountChartWhenReady({
      container: itemsChartContainerRef.current,
      canvas: itemsChartRef.current,
      instanceRef: itemsChartInstance,
      create: () => {
        if (!itemsChartRef.current) return null
        return createChart(itemsChartRef.current, {
          type: 'line',
          data: {
            labels,
            datasets: itemsToShow.map((item, i) => ({
              label: `${item.major} - ${item.minor}`.slice(0, 20),
              data: order.map(p =>
                item.othersMonths[p.year_month] ? parseFloat(item.othersMonths[p.year_month]) : null
              ),
              borderColor: colors[i % colors.length],
              backgroundColor: colors[i % colors.length].replace('rgb', 'rgba').replace(')', ', 0.1)'),
              borderWidth: 2,
              pointRadius: 4,
              pointHoverRadius: 6,
              tension: 0.3,
              spanGaps: true,
            })),
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: {
              legend: { display: true, position: 'top' },
              tooltip: {
                callbacks: {
                  label: (ctx) =>
                    `${ctx.dataset.label}: ${ctx.parsed.y != null ? ctx.parsed.y.toFixed(1) : '-'}点`,
                },
              },
            },
            scales: {
              y: {
                beginAtZero: true,
                max: 10,
                ticks: { stepSize: 1 },
                title: { display: true, text: '評価点（10点満点）' },
              },
              x: {
                title: { display: true, text: '年月' },
                ticks: { maxRotation: 45, minRotation: 35, maxTicksLimit: 12, font: { size: 11 } },
              },
            },
          },
        })
      },
    })
  }, [filteredPeriods, filteredMonthlyData, selectedMinorItemId, loading])

  // ピックアップ項目の推移グラフ
  useEffect(() => {
    if (!pickupItem || filteredPeriods.length === 0) {
      if (pickupChartInstance.current) {
        pickupChartInstance.current.destroy()
        pickupChartInstance.current = null
      }
      return
    }
    if (loading) return

    const order = [...filteredPeriods].reverse()
    const labels = order.map(p => p.year_month)
    const othersScores = order.map(p => {
      const row = filteredMonthlyData.find(
        d => d.item_id === pickupItem.id && d.year_month === p.year_month && d.avg_score != null
      )
      return row?.avg_score ?? null
    })
    const selfScores = order.map(p => {
      const row = filteredMonthlyData.find(
        d => d.item_id === pickupItem.id && d.year_month === p.year_month && d.self_score != null
      )
      return row?.self_score ?? null
    })

    return mountChartWhenReady({
      container: pickupChartContainerRef.current,
      canvas: pickupChartRef.current,
      instanceRef: pickupChartInstance,
      create: () => {
        if (!pickupChartRef.current) return null
        return createChart(pickupChartRef.current, {
          type: 'line',
          data: {
            labels,
            datasets: [
              {
                label: '他者評価',
                data: othersScores,
                borderColor: 'rgb(217, 119, 6)',
                backgroundColor: 'rgba(217, 119, 6, 0.1)',
                borderWidth: 3,
                pointBackgroundColor: 'rgb(217, 119, 6)',
                pointBorderColor: '#fff',
                pointBorderWidth: 2,
                pointRadius: 6,
                pointHoverRadius: 8,
                tension: 0.3,
                fill: true,
                spanGaps: true,
              },
              {
                label: '自己評価',
                data: selfScores,
                borderColor: 'rgb(168, 85, 247)',
                backgroundColor: 'rgba(168, 85, 247, 0.08)',
                borderWidth: 2,
                pointBackgroundColor: 'rgb(168, 85, 247)',
                pointBorderColor: '#fff',
                pointBorderWidth: 2,
                pointRadius: 5,
                pointHoverRadius: 7,
                tension: 0.3,
                fill: false,
                spanGaps: true,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: {
              legend: { display: true, position: 'top' },
              tooltip: {
                callbacks: {
                  label: (ctx) =>
                    `${ctx.dataset.label}: ${ctx.parsed.y != null ? ctx.parsed.y.toFixed(1) : '-'}点`,
                },
              },
            },
            scales: {
              y: {
                beginAtZero: true,
                max: 10,
                ticks: { stepSize: 1 },
                title: { display: true, text: '評価点（10点満点）' },
              },
              x: {
                title: { display: true, text: '年月' },
                ticks: { maxRotation: 45, minRotation: 35, maxTicksLimit: 12, font: { size: 11 } },
              },
            },
          },
        })
      },
    })
  }, [pickupItem, filteredPeriods, filteredMonthlyData, loading])

  async function loadActionPlan() {
    try {
      const actionRes = await fetch('/api/pickup-action-plan', { credentials: 'include' })
      if (actionRes.ok) {
        const actionData = await actionRes.json()
        const text = typeof actionData.action_text === 'string' ? actionData.action_text : ''
        setActionText(text)
        setSavedActionText(text)
      } else {
        setActionText('')
        setSavedActionText('')
      }
    } catch {
      setActionText('')
      setSavedActionText('')
    }
  }

  async function loadMonthlyData() {
    try {
      const [response, confirmRes] = await Promise.all([
        fetch('/api/evaluations/monthly', { credentials: 'include' }),
        fetch('/api/pickup-confirm', { credentials: 'include' }),
      ])
      if (response.ok) {
        const data = await response.json()
        setPeriods(data.periods || [])
        setMonthlyData(data.monthlyData || [])
        setPickupItem(data.pickup_item ?? null)
        setEmptyMessage(data.message ?? null)
      }
      let confirmed = false
      if (confirmRes.ok) {
        const confirmData = await confirmRes.json()
        confirmed = confirmData.confirmed === true
        setPickupConfirmed(confirmed)
        setPickupConfirmedAt(confirmData.confirmed_at ?? null)
        setGoalAchieved(
          typeof confirmData.goal_achieved === 'boolean' ? confirmData.goal_achieved : null
        )
      } else {
        setPickupConfirmed(false)
        setPickupConfirmedAt(null)
        setGoalAchieved(null)
      }
      // loading を先に下ろす。await の前に periods だけ入ると canvas 未マウントのまま
      // グラフ effect が走り、その後 loading=false でも deps 不変で再生成されない。
      setLoading(false)
      if (!isAdmin && confirmed) {
        await loadActionPlan()
      } else {
        setActionText('')
        setSavedActionText('')
      }
    } catch (error) {
      console.error('Failed to load monthly data:', error)
      setLoading(false)
    }
  }

  async function handleSetGoalAchieved(achieved: boolean) {
    if (savingGoal || isAdmin || !pickupItem) return
    // 同じ選択でも未確認なら確認済みにする／選択変更時は必ず保存
    if (goalAchieved === achieved && pickupConfirmed) return
    setSavingGoal(true)
    try {
      const response = await fetch('/api/pickup-confirm', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ goal_achieved: achieved }),
      })
      if (response.ok) {
        const data = await response.json()
        setPickupConfirmed(true)
        setPickupConfirmedAt(data.confirmed_at ?? new Date().toISOString())
        setGoalAchieved(typeof data.goal_achieved === 'boolean' ? data.goal_achieved : achieved)
        await loadActionPlan()
      } else {
        const data = await response.json().catch(() => ({}))
        alert(data.error || '目標達成の保存に失敗しました')
      }
    } catch {
      alert('目標達成の保存に失敗しました')
    } finally {
      setSavingGoal(false)
    }
  }

  const isActionPlanSavedFilled = savedActionText.trim().length > 0
  const isActionPlanDraftFilled = actionText.trim().length > 0

  async function saveActionPlan() {
    if (isSavingAction || !pickupItem || !pickupConfirmed) return
    if (!isActionPlanDraftFilled) {
      if (!confirm('取り組み内容が空です。未入力のまま保存（クリア）しますか？')) {
        return
      }
    }

    setIsSavingAction(true)
    try {
      const response = await fetch('/api/pickup-action-plan', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ action_text: actionText }),
      })
      if (response.ok) {
        const data = await response.json()
        const text = typeof data.action_text === 'string' ? data.action_text : ''
        setActionText(text)
        setSavedActionText(text)
        alert(text.trim() ? '取り組み内容を保存しました' : '取り組み内容をクリアしました')
      } else {
        const data = await response.json().catch(() => ({}))
        alert(data.error || 'エラーが発生しました')
      }
    } catch {
      alert('エラーが発生しました')
    } finally {
      setIsSavingAction(false)
    }
  }

  function handleExportCsv() {
    const rows = monthlyData.map(d => ({
      year_month: d.year_month,
      item_id: d.item_id,
      major_category: d.major_category ?? '',
      minor_category: d.minor_category ?? '',
      avg_score: d.avg_score ?? '',
      count: d.count,
      self_score: d.self_score ?? '',
    }))
    const headers = [
      { key: 'year_month', label: '年月' },
      { key: 'item_id', label: '項目ID' },
      { key: 'major_category', label: '大項目' },
      { key: 'minor_category', label: '中項目' },
      { key: 'avg_score', label: '他者評価平均' },
      { key: 'count', label: '評価数' },
      { key: 'self_score', label: '自己評価' },
    ]
    downloadCsv(rows, headers, `月次_${new Date().toISOString().slice(0, 10)}.csv`)
  }

  if (loading) {
    return <div>読み込み中...</div>
  }

  if (periods.length === 0) {
    return (
      <div className="bg-white rounded-lg shadow p-4 sm:p-6">
        <h2 className="text-lg sm:text-xl font-bold mb-4">
          <i className="fas fa-calendar-alt mr-2"></i>あなたの評価推移
        </h2>
        <p className="text-gray-400 text-center py-8 text-sm sm:text-base">
          <i className="fas fa-info-circle mr-2"></i>{emptyMessage || 'まだ評価データがありません'}
        </p>
      </div>
    )
  }

  // データを整形（表示期間で絞り込んだデータを使用）
  const itemMap: Record<number, {
    id: number
    major: string
    minor: string
    othersMonths: Record<string, string>
    selfMonths: Record<string, string>
  }> = {}

  filteredMonthlyData.forEach(data => {
    if (!itemMap[data.item_id]) {
      itemMap[data.item_id] = {
        id: data.item_id,
        major: data.major_category,
        minor: data.minor_category,
        othersMonths: {},
        selfMonths: {},
      }
    }
    if (data.avg_score !== null) {
      itemMap[data.item_id].othersMonths[data.year_month] = data.avg_score.toFixed(1)
    }
    if (data.self_score !== null) {
      itemMap[data.item_id].selfMonths[data.year_month] = data.self_score.toFixed(1)
    }
  })

  const items = Object.values(itemMap)

  // 総合平均（月別）・前月比
  const periodOrder = [...filteredPeriods].reverse()
  const othersAvgByPeriod = periodOrder.map(p => {
    const withData = items.filter(item => item.othersMonths[p.year_month])
    if (withData.length === 0) return null
    return withData.reduce((sum, item) => sum + parseFloat(item.othersMonths[p.year_month]), 0) / withData.length
  })
  const selfAvgByPeriod = periodOrder.map(p => {
    const withData = items.filter(item => item.selfMonths[p.year_month])
    if (withData.length === 0) return null
    return withData.reduce((sum, item) => sum + parseFloat(item.selfMonths[p.year_month]), 0) / withData.length
  })
  const latestOthers = othersAvgByPeriod[periodOrder.length - 1]
  const prevOthers = periodOrder.length >= 2 ? othersAvgByPeriod[periodOrder.length - 2] : null
  const latestSelf = selfAvgByPeriod[periodOrder.length - 1]
  const prevSelf = periodOrder.length >= 2 ? selfAvgByPeriod[periodOrder.length - 2] : null
  const othersDiff = latestOthers != null && prevOthers != null ? latestOthers - prevOthers : null
  const selfDiff = latestSelf != null && prevSelf != null ? latestSelf - prevSelf : null

  // ピックアップ項目の最新点・前月比
  const pickupItemData = pickupItem ? itemMap[pickupItem.id] : null
  const pickupOthersByPeriod = periodOrder.map(p => {
    const v = pickupItemData?.othersMonths[p.year_month]
    return v != null ? parseFloat(v) : null
  })
  const pickupSelfByPeriod = periodOrder.map(p => {
    const v = pickupItemData?.selfMonths[p.year_month]
    return v != null ? parseFloat(v) : null
  })
  const pickupLatestOthers = pickupOthersByPeriod[periodOrder.length - 1] ?? null
  const pickupPrevOthers = periodOrder.length >= 2 ? pickupOthersByPeriod[periodOrder.length - 2] : null
  const pickupLatestSelf = pickupSelfByPeriod[periodOrder.length - 1] ?? null
  const pickupPrevSelf = periodOrder.length >= 2 ? pickupSelfByPeriod[periodOrder.length - 2] : null
  const pickupOthersDiff =
    pickupLatestOthers != null && pickupPrevOthers != null
      ? pickupLatestOthers - pickupPrevOthers
      : null
  const pickupSelfDiff =
    pickupLatestSelf != null && pickupPrevSelf != null
      ? pickupLatestSelf - pickupPrevSelf
      : null

  // 枠色は他者評価の前月比で判定（上昇=緑 / 横ばい・比較なし=青 / 低下=赤）
  const pickupFrameTone =
    pickupOthersDiff == null
      ? 'neutral'
      : pickupOthersDiff > 0
        ? 'up'
        : pickupOthersDiff < 0
          ? 'down'
          : 'neutral'
  const pickupFrameClass =
    pickupFrameTone === 'up'
      ? 'border-green-500 bg-gradient-to-br from-green-50 to-emerald-50'
      : pickupFrameTone === 'down'
        ? 'border-red-500 bg-gradient-to-br from-red-50 to-rose-50'
        : 'border-blue-500 bg-gradient-to-br from-blue-50 to-sky-50'
  const pickupTitleClass =
    pickupFrameTone === 'up'
      ? 'text-green-800'
      : pickupFrameTone === 'down'
        ? 'text-red-800'
        : 'text-blue-800'
  const pickupInnerBorderClass =
    pickupFrameTone === 'up'
      ? 'border-green-200'
      : pickupFrameTone === 'down'
        ? 'border-red-200'
        : 'border-blue-200'

  function renderScoreDiff(diff: number | null) {
    if (diff == null) return <span className="text-gray-400 text-sm">比較データなし</span>
    const tone =
      diff > 0 ? 'text-green-600' : diff < 0 ? 'text-red-600' : 'text-gray-600'
    return (
      <span className={`${tone} font-bold flex items-center gap-1`}>
        {diff > 0 && <i className="fas fa-arrow-trend-up" />}
        {diff < 0 && <i className="fas fa-arrow-trend-down" />}
        {diff === 0 && <i className="fas fa-minus" />}
        {diff > 0 ? ` +${diff.toFixed(1)}点 上昇` : diff < 0 ? ` ${diff.toFixed(1)}点 低下` : ' 横ばい'}
      </span>
    )
  }

  return (
    <div className="bg-white rounded-lg shadow p-3 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3 sm:mb-4">
        <h2 className="text-lg sm:text-xl font-bold">
          <i className="fas fa-calendar-alt mr-2"></i>あなたの評価推移
        </h2>
        <div className="flex items-center gap-2">
          <label className="text-sm font-medium text-gray-700 whitespace-nowrap">表示期間:</label>
          <select
            value={periodRange}
            onChange={(e) => setPeriodRange(e.target.value as PeriodRangeValue)}
            className="px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm bg-white"
          >
            {PERIOD_RANGE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>
      </div>
      <p className="text-xs sm:text-sm text-gray-600 mb-4 sm:mb-6">
        <i className="fas fa-info-circle mr-2"></i>過去の評価結果と比較できます
      </p>

      {/* ピックアップ項目（管理者設定） */}
      {pickupItem && (
        <div className={`mb-4 sm:mb-6 rounded-xl border-2 p-3 sm:p-5 ${pickupFrameClass}`}>
          <div className="mb-3 sm:mb-4 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className={`text-base sm:text-lg font-bold ${pickupTitleClass}`}>
                <i className="fas fa-star mr-2"></i>
                ピックアップ {pickupItem.display_order}番
              </h3>
              <p className="text-sm text-gray-700 mt-1">
                <span className="font-medium">{pickupItem.major_category}</span>
                <span className="mx-1 text-gray-400">/</span>
                {pickupItem.minor_category}
              </p>
            </div>
            {!isAdmin && (
              <div className="shrink-0 flex flex-col items-end gap-2">
                {pickupConfirmed && goalAchieved != null && (
                  <div className="inline-flex flex-col items-end gap-0.5">
                    <span className="inline-flex items-center px-4 py-2 rounded-lg bg-green-100 text-green-700 text-sm font-bold min-h-[40px]">
                      <i className="fas fa-check-circle mr-1.5"></i>確認済み
                    </span>
                    {pickupConfirmedAt && (
                      <span className="text-[10px] text-gray-500">
                        {new Date(pickupConfirmedAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}
                      </span>
                    )}
                  </div>
                )}

                <div className="inline-flex flex-col items-end gap-1">
                  <span className="text-[11px] font-medium text-gray-600">目標達成の可否</span>
                  <div className="inline-flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSetGoalAchieved(true)}
                      disabled={savingGoal}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold touch-manipulation min-h-[36px] border ${
                        goalAchieved === true
                          ? 'bg-green-600 border-green-600 text-white'
                          : 'bg-white border-green-400 text-green-700 hover:bg-green-50'
                      } disabled:opacity-50`}
                    >
                      {savingGoal && goalAchieved !== true ? (
                        <i className="fas fa-spinner fa-spin"></i>
                      ) : (
                        <i className="fas fa-trophy"></i>
                      )}
                      達成
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetGoalAchieved(false)}
                      disabled={savingGoal}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs sm:text-sm font-bold touch-manipulation min-h-[36px] border ${
                        goalAchieved === false
                          ? 'bg-red-600 border-red-600 text-white'
                          : 'bg-white border-red-300 text-red-700 hover:bg-red-50'
                      } disabled:opacity-50`}
                    >
                      {savingGoal && goalAchieved !== false ? (
                        <i className="fas fa-spinner fa-spin"></i>
                      ) : (
                        <i className="fas fa-times"></i>
                      )}
                      未達成
                    </button>
                  </div>
                  <span className="text-[10px] text-gray-500 whitespace-nowrap">
                    前月より上昇＝達成、低下・横ばい＝未達成を選択してください
                  </span>
                </div>
              </div>
            )}
          </div>

          {!isAdmin && pickupConfirmed && (
            <div className="mb-3 sm:mb-4 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-xs sm:text-sm font-bold text-amber-900">
                      <i className="fas fa-pen mr-1 text-amber-500"></i>
                      翌月の取り組み
                    </h4>
                    <span
                      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${
                        isActionPlanSavedFilled ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      <i className={`fas ${isActionPlanSavedFilled ? 'fa-check' : 'fa-pen'} mr-1`}></i>
                      {isActionPlanSavedFilled ? '入力済' : '未入力'}
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-600 mt-0.5">
                    結果を確認したあと、翌月に意識して取り組む内容を記入してください
                  </p>
                </div>
                <button
                  type="button"
                  onClick={saveActionPlan}
                  disabled={isSavingAction}
                  aria-busy={isSavingAction}
                  className="shrink-0 bg-amber-500 hover:bg-amber-600 disabled:bg-amber-300 disabled:cursor-not-allowed text-white font-bold px-3 py-1.5 rounded-lg text-xs sm:text-sm touch-manipulation min-h-[36px]"
                >
                  {isSavingAction ? (
                    <>
                      <i className="fas fa-spinner fa-spin mr-1"></i>保存中…
                    </>
                  ) : (
                    <>
                      <i className="fas fa-save mr-1"></i>取り組みを保存
                    </>
                  )}
                </button>
              </div>
              <textarea
                value={actionText}
                onChange={(e) => setActionText(e.target.value)}
                rows={2}
                maxLength={2000}
                placeholder="翌月に意識して取り組む具体的な内容を記入"
                className={`w-full border rounded-md px-2.5 py-1.5 text-sm bg-white focus:ring-2 focus:ring-amber-400 focus:border-amber-400 ${
                  isActionPlanDraftFilled ? 'border-gray-300' : 'border-amber-400'
                }`}
              />
              <div className="mt-0.5 text-right text-[10px] text-gray-500">{actionText.trim().length} / 2000</div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 sm:gap-4 mb-3 sm:mb-4">
            <div className={`bg-white border-2 rounded-xl px-4 py-5 sm:px-8 sm:py-6 shadow-sm ${pickupInnerBorderClass}`}>
              <div className="text-xs sm:text-sm font-medium text-gray-500 mb-2">他者評価（最新）</div>
              <div className={`leading-none font-black tracking-tight ${pickupTitleClass}`}>
                {pickupLatestOthers != null ? (
                  <>
                    <span className="text-4xl sm:text-5xl">{pickupLatestOthers.toFixed(1)}</span>
                    <span className="text-xl sm:text-2xl ml-0.5">点</span>
                  </>
                ) : (
                  <span className="text-4xl sm:text-5xl">—</span>
                )}
              </div>
              <div className="mt-3 text-sm sm:text-base">{renderScoreDiff(pickupOthersDiff)}</div>
            </div>
            <div className={`bg-white border-2 rounded-xl px-4 py-5 sm:px-8 sm:py-6 shadow-sm ${pickupInnerBorderClass}`}>
              <div className="text-xs sm:text-sm font-medium text-gray-500 mb-2">自己評価（最新）</div>
              <div className="leading-none font-black tracking-tight text-purple-700">
                {pickupLatestSelf != null ? (
                  <>
                    <span className="text-4xl sm:text-5xl">{pickupLatestSelf.toFixed(1)}</span>
                    <span className="text-xl sm:text-2xl ml-0.5">点</span>
                  </>
                ) : (
                  <span className="text-4xl sm:text-5xl">—</span>
                )}
              </div>
              <div className="mt-3 text-sm sm:text-base">{renderScoreDiff(pickupSelfDiff)}</div>
            </div>
          </div>
          <div
            ref={pickupChartContainerRef}
            className={`bg-white border rounded-lg p-3 sm:p-4 h-[240px] sm:h-[280px] min-h-[180px] w-full min-w-0 relative ${pickupInnerBorderClass}`}
          >
            <canvas ref={pickupChartRef} className="block" />
          </div>
        </div>
      )}

      {/* 前月比サマリー */}
      {filteredPeriods.length >= 2 && (othersDiff != null || selfDiff != null) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 mb-4 sm:mb-6">
          <div className="rounded-xl border-2 border-gray-200 bg-gray-50 p-4 flex items-center justify-between">
            <span className="text-gray-700 font-medium">他者評価の推移</span>
            {othersDiff != null && (
              <span
                className={
                  othersDiff > 0
                    ? 'text-green-600 font-bold flex items-center gap-1'
                    : othersDiff < 0
                      ? 'text-red-600 font-bold flex items-center gap-1'
                      : 'text-gray-600 font-bold flex items-center gap-1'
                }
              >
                {othersDiff > 0 && <i className="fas fa-arrow-trend-up" />}
                {othersDiff < 0 && <i className="fas fa-arrow-trend-down" />}
                {othersDiff === 0 && <i className="fas fa-minus" />}
                {othersDiff > 0 ? ` +${othersDiff.toFixed(1)}点 上昇` : othersDiff < 0 ? ` ${othersDiff.toFixed(1)}点 低下` : ' 横ばい'}
              </span>
            )}
          </div>
          <div className="rounded-xl border-2 border-gray-200 bg-gray-50 p-4 flex items-center justify-between">
            <span className="text-gray-700 font-medium">自己評価の推移</span>
            {selfDiff != null && (
              <span
                className={
                  selfDiff > 0
                    ? 'text-green-600 font-bold flex items-center gap-1'
                    : selfDiff < 0
                      ? 'text-red-600 font-bold flex items-center gap-1'
                      : 'text-gray-600 font-bold flex items-center gap-1'
                }
              >
                {selfDiff > 0 && <i className="fas fa-arrow-trend-up" />}
                {selfDiff < 0 && <i className="fas fa-arrow-trend-down" />}
                {selfDiff === 0 && <i className="fas fa-minus" />}
                {selfDiff > 0 ? ` +${selfDiff.toFixed(1)}点 上昇` : selfDiff < 0 ? ` ${selfDiff.toFixed(1)}点 低下` : ' 横ばい'}
              </span>
            )}
          </div>
        </div>
      )}

      {/* 総合平均の推移グラフ */}
      <div className="mb-4 sm:mb-6">
        <h3 className="text-base sm:text-lg font-bold text-gray-700 mb-3 sm:mb-4">
          <i className="fas fa-chart-line mr-2"></i>総合平均の推移
        </h3>
        <div
          ref={avgChartContainerRef}
          className="bg-white border border-gray-200 rounded-lg p-3 sm:p-4 h-[260px] sm:h-[300px] min-h-[200px] w-full min-w-0 relative"
        >
          <canvas ref={avgChartRef} className="block" />
        </div>
      </div>

      {/* 項目別推移グラフ（大項目・中項目プルダウンで選択） */}
      <div ref={itemsChartSectionRef} className="mb-4 sm:mb-6 scroll-mt-4">
        <h3 className="text-base sm:text-lg font-bold text-gray-700 mb-3 sm:mb-4">
          <i className="fas fa-chart-line mr-2"></i>項目別評価の推移
        </h3>
        <div className="mb-4 p-3 sm:p-4 bg-gray-50 rounded-lg border border-gray-200">
          <p className="text-xs sm:text-sm font-medium text-gray-700 mb-3">表示する項目を選択</p>
          <div className="flex flex-col sm:flex-row flex-wrap gap-3 sm:gap-4 sm:items-end">
            <div className="w-full sm:min-w-[140px] sm:max-w-[200px]">
              <label className="block text-xs text-gray-500 mb-1">大項目</label>
              <select
                value={selectedMajor || items[0]?.major || ''}
                onChange={e => {
                  const major = e.target.value
                  setSelectedMajor(major)
                  const inMajor = items.filter(i => i.major === major)
                  setSelectedMinorItemId(inMajor.length > 0 ? inMajor[0].id : null)
                }}
                className="w-full border border-gray-300 rounded px-3 py-2.5 bg-white text-gray-800 text-base touch-manipulation"
              >
                {[...new Set(items.map(i => i.major))].map(major => (
                  <option key={major} value={major}>{major}</option>
                ))}
              </select>
            </div>
            <div className="w-full sm:min-w-[180px] sm:max-w-[280px]">
              <label className="block text-xs text-gray-500 mb-1">中項目</label>
              <select
                value={selectedMinorItemId ?? items.filter(i => i.major === (selectedMajor || items[0]?.major))[0]?.id ?? ''}
                onChange={e => setSelectedMinorItemId(e.target.value === '' ? null : Number(e.target.value))}
                className="w-full border border-gray-300 rounded px-3 py-2.5 bg-white text-gray-800 text-base touch-manipulation"
              >
                {items
                  .filter(i => i.major === (selectedMajor || items[0]?.major))
                  .map(item => (
                    <option key={item.id} value={item.id}>
                      {item.minor}
                    </option>
                  ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => {
                if (selectedMinorItemId != null) {
                  const isNarrow = typeof window !== 'undefined' && window.innerWidth < 768
                  const rowId = isNarrow ? `detail-row-${selectedMinorItemId}` : `detail-row-pc-${selectedMinorItemId}`
                  const rowEl = document.getElementById(rowId)
                  if (rowEl) {
                    rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    return
                  }
                }
                detailTableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 text-sm font-medium shrink-0"
            >
              <i className="fas fa-arrow-down mr-1"></i>詳細へ
            </button>
          </div>
        </div>
        <div
          ref={itemsChartContainerRef}
          className="bg-white border border-gray-200 rounded-lg p-3 sm:p-4 h-[320px] sm:h-[400px] min-h-[240px] w-full min-w-0 relative"
        >
          <canvas ref={itemsChartRef} className="block" />
        </div>
      </div>

      {/* 詳細データ表（「グラフへ」バーは画面上部に固定） */}
      <div ref={detailTableRef} className="scroll-mt-4">
        <div
          className="flex flex-wrap items-center justify-between gap-3 py-3 mb-3 sm:mb-4 bg-white border-b border-gray-200 -mx-3 px-3 sm:mx-0 sm:px-0 sm:border-0"
          style={{ position: 'sticky', top: '3.5rem', zIndex: 20 }}
        >
          <h3 className="text-base sm:text-lg font-bold text-gray-700">
            <i className="fas fa-table mr-2"></i>項目別評価の推移（詳細）
          </h3>
          <button
            type="button"
            onClick={() => itemsChartSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 text-sm font-medium shadow-sm"
          >
            <i className="fas fa-arrow-up mr-1"></i>グラフへ
          </button>
        </div>
        {/* スマホ: 月度を縦並びのカード表示（横スクロール不要） */}
        <div className="md:hidden space-y-4">
          {items.map(item => (
            <div key={item.id} id={`detail-row-${item.id}`} className="border border-gray-200 rounded-lg overflow-hidden bg-white shadow-sm">
              <div className="px-3 py-2.5 bg-gray-100 border-b border-gray-200">
                <div className="font-semibold text-gray-800 text-sm">{item.major}</div>
                <div className="text-xs text-gray-600 mt-0.5">{item.minor}</div>
              </div>
              <div className="divide-y divide-gray-100">
                {filteredPeriods.map((p, colIndex) => {
                  const othersScore = item.othersMonths[p.year_month] || '-'
                  const selfScore = item.selfMonths[p.year_month] || '-'
                  const prevPeriod = filteredPeriods[colIndex + 1]
                  const prevOthers = prevPeriod ? item.othersMonths[prevPeriod.year_month] : null
                  let trendIcon = null
                  if (othersScore !== '-' && prevOthers) {
                    const curr = parseFloat(othersScore)
                    const prev = parseFloat(prevOthers)
                    const diff = curr - prev
                    if (diff > 0) trendIcon = <i className="fas fa-arrow-up text-green-600 ml-1 text-xs" />
                    else if (diff < 0) trendIcon = <i className="fas fa-arrow-down text-red-600 ml-1 text-xs" />
                    else trendIcon = <i className="fas fa-minus text-gray-400 ml-1 text-xs" />
                  }
                  return (
                    <div key={p.year_month} className="flex items-center justify-between gap-2 px-3 py-2.5 text-sm">
                      <span className="font-medium text-gray-800 shrink-0 min-w-[4.25rem] whitespace-nowrap">{p.year_month}</span>
                      <div className="flex items-center gap-3 justify-end min-w-0 shrink min-h-[1.5em]">
                        <span className="text-blue-600 font-semibold shrink-0 inline-flex items-baseline gap-0.5 whitespace-nowrap">
                          <span>他者:</span>
                          <span className="w-10 sm:w-12 text-right tabular-nums">{othersScore}{othersScore !== '-' ? '点' : ''}</span>
                        </span>
                        <span className="inline-flex items-center justify-center w-5 shrink-0 text-center" aria-hidden>{trendIcon}</span>
                        <span className="text-purple-600 font-semibold shrink-0 inline-flex items-baseline gap-0.5 whitespace-nowrap">
                          <span>自己:</span>
                          <span className="w-10 sm:w-12 text-right tabular-nums">{selfScore}{selfScore !== '-' ? '点' : ''}</span>
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          ))}
        </div>

        {/* PC: 表（横スクロールあり） */}
        <div className="hidden md:block overflow-x-auto -mx-3 sm:mx-0" style={{ WebkitOverflowScrolling: 'touch' }}>
          <table className="min-w-full border-collapse border border-gray-300 text-sm sm:text-base">
            <thead>
              <tr>
                <th className="border border-gray-300 bg-gray-700 text-white px-2 sm:px-4 py-2 sm:py-3 text-left sticky left-0 z-10 text-xs sm:text-base whitespace-nowrap" style={{ minWidth: '8em' }}>
                  評価項目
                </th>
                {filteredPeriods.map((p) => (
                  <th key={p.year_month} className="border border-gray-300 bg-blue-700 text-white px-2 sm:px-4 py-2 sm:py-3 text-center min-w-[72px] sm:min-w-[120px] text-xs sm:text-base">
                    {p.year_month}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {items.map(item => (
                <tr key={item.id} id={`detail-row-pc-${item.id}`} className="hover:bg-blue-50 scroll-mt-24">
                  <td className="border border-gray-300 bg-white px-4 py-3 sticky left-0 z-10 whitespace-nowrap" style={{ minWidth: '8em' }}>
                    <div className="result-major-category">{item.major}</div>
                    <div className="result-minor-category">{item.minor}</div>
                  </td>
                  {filteredPeriods.map((p, colIndex) => {
                    const othersScore = item.othersMonths[p.year_month] || '-'
                    const selfScore = item.selfMonths[p.year_month] || '-'
                    const prevPeriod = filteredPeriods[colIndex + 1]
                    const prevOthers = prevPeriod ? item.othersMonths[prevPeriod.year_month] : null
                    let trendIcon = null
                    if (othersScore !== '-' && prevOthers) {
                      const curr = parseFloat(othersScore)
                      const prev = parseFloat(prevOthers)
                      const diff = curr - prev
                      if (diff > 0) {
                        trendIcon = <i className="fas fa-arrow-up text-green-600 ml-1 text-sm" title={`前月比 +${diff.toFixed(1)}点 上昇`} />
                      } else if (diff < 0) {
                        trendIcon = <i className="fas fa-arrow-down text-red-600 ml-1 text-sm" title={`前月比 ${diff.toFixed(1)}点 低下`} />
                      } else {
                        trendIcon = <i className="fas fa-minus text-gray-400 ml-1 text-sm" title="前月と同じ" />
                      }
                    }
                    return (
                      <td key={p.year_month} className="border border-gray-300 bg-white px-4 py-3 text-center">
                        <div className="mb-1 flex items-center justify-center flex-wrap gap-0.5">
                          <span className="text-xs text-gray-500">他者:</span>
                          <span className="text-lg font-bold text-blue-600">
                            {othersScore}{othersScore !== '-' ? '点' : ''}
                          </span>
                          {trendIcon}
                        </div>
                        <div>
                          <span className="text-xs text-gray-500">自己:</span>
                          <span className="text-sm font-semibold text-purple-600">
                            {selfScore}{selfScore !== '-' ? '点' : ''}
                          </span>
                        </div>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* データログ・CSV出力（管理者のみ） */}
      {isAdmin && (
        <div className="mt-6 pt-4 border-t border-gray-200">
          <h3 className="text-base sm:text-lg font-bold text-gray-700 mb-3 sm:mb-4">
            <i className="fas fa-file-alt mr-2"></i>データログ・CSV出力
          </h3>
          <div className="flex flex-col sm:flex-row flex-wrap gap-3 sm:gap-4 mb-3">
            <button
              type="button"
              onClick={() => setShowDataLog(prev => !prev)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 text-sm font-medium"
            >
              <i className={`fas fa-${showDataLog ? 'chevron-up' : 'chevron-down'}`}></i>
              {showDataLog ? 'ログを閉じる' : 'ログを表示'}
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-green-600 text-white hover:bg-green-700 text-sm font-medium"
            >
              <i className="fas fa-file-csv"></i>
              CSV出力
            </button>
          </div>
          {showDataLog && (
            <div className="bg-gray-900 text-gray-100 rounded-lg p-4 overflow-auto max-h-[400px]">
              <pre className="text-xs sm:text-sm whitespace-pre-wrap break-all">
                {JSON.stringify(monthlyData, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
