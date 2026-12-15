'use client'

import { useEffect, useMemo, useState } from 'react'

interface Member {
  id: number
  name: string
  team: string | null
  username: string
  role: string
}

interface PickupItem {
  id: number
  display_order: number
  major_category: string
  minor_category: string
}

interface PlanRow {
  member_id: number
  member_name: string
  member_team: string | null
  member_username: string
  display_order: number
  major_category: string
  minor_category: string
  action_text: string
  updated_at: string
  is_filled: boolean
}

interface ConfirmRow {
  member_id: number
  confirmed: boolean
  confirmed_at: string | null
  goal_achieved: boolean | null
}

export default function PickupActionsTab() {
  const [loading, setLoading] = useState(true)
  const [yearMonths, setYearMonths] = useState<{ year_month: string }[]>([])
  const [selectedYearMonth, setSelectedYearMonth] = useState('')
  const [members, setMembers] = useState<Member[]>([])
  const [plans, setPlans] = useState<PlanRow[]>([])
  const [confirms, setConfirms] = useState<ConfirmRow[]>([])
  const [pickupItem, setPickupItem] = useState<PickupItem | null>(null)
  const [filterTeam, setFilterTeam] = useState('')
  const [filterStatus, setFilterStatus] = useState<'all' | 'filled' | 'missing'>('all')
  const [filterConfirm, setFilterConfirm] = useState<'all' | 'confirmed' | 'unconfirmed'>('all')
  const [filterGoal, setFilterGoal] = useState<'all' | 'achieved' | 'not_achieved' | 'unset'>('all')

  useEffect(() => {
    loadBase()
  }, [])

  useEffect(() => {
    if (!selectedYearMonth) return
    loadPlans(selectedYearMonth)
  }, [selectedYearMonth])

  async function loadBase() {
    try {
      const [ymRes, membersRes, periodsRes, confirmRes] = await Promise.all([
        fetch('/api/admin/evaluation-year-months', { credentials: 'include' }),
        fetch('/api/members', { credentials: 'include' }),
        fetch('/api/admin/evaluation-periods', { credentials: 'include' }),
        fetch('/api/admin/pickup-confirms', { credentials: 'include' }),
      ])

      const months: { year_month: string }[] = []
      if (ymRes.ok) {
        const data = await ymRes.json()
        months.push(...(data.year_months || []))
      }
      if (periodsRes.ok) {
        const data = await periodsRes.json()
        for (const p of data.periods || []) {
          if (p.year_month && !months.some((m) => m.year_month === p.year_month)) {
            months.push({ year_month: p.year_month })
          }
        }
      }
      months.sort((a, b) => b.year_month.localeCompare(a.year_month))
      setYearMonths(months)
      if (months.length > 0) {
        setSelectedYearMonth((prev) => prev || months[0].year_month)
      } else {
        const fallback = new Date().toISOString().slice(0, 7)
        setYearMonths([{ year_month: fallback }])
        setSelectedYearMonth(fallback)
      }

      if (membersRes.ok) {
        const data = await membersRes.json()
        setMembers(
          (data.members || []).filter((m: Member) => m.role === 'user' && m.team)
        )
      }

      if (confirmRes.ok) {
        const data = await confirmRes.json()
        setConfirms(data.confirms || [])
        if (data.pickup_item) setPickupItem(data.pickup_item)
      }
    } catch (error) {
      console.error('Failed to load pickup actions base:', error)
    } finally {
      setLoading(false)
    }
  }

  async function loadPlans(yearMonth: string) {
    try {
      const [planRes, confirmRes] = await Promise.all([
        fetch(`/api/admin/pickup-action-plans?year_month=${encodeURIComponent(yearMonth)}`, {
          credentials: 'include',
        }),
        fetch('/api/admin/pickup-confirms', { credentials: 'include' }),
      ])
      if (planRes.ok) {
        const data = await planRes.json()
        setPlans(data.plans || [])
        if (data.pickup_item) setPickupItem(data.pickup_item)
      } else {
        setPlans([])
      }
      if (confirmRes.ok) {
        const data = await confirmRes.json()
        setConfirms(data.confirms || [])
        if (data.pickup_item) setPickupItem(data.pickup_item)
      }
    } catch {
      setPlans([])
    }
  }

  function exportCSV() {
    if (!selectedYearMonth) return
    window.location.href = `/api/admin/export-pickup-action-csv?year_month=${encodeURIComponent(selectedYearMonth)}`
  }

  function exportPDF() {
    if (!selectedYearMonth) return
    window.location.href = `/api/admin/export-pickup-action-pdf?year_month=${encodeURIComponent(selectedYearMonth)}`
  }

  const planByMemberId = useMemo(() => {
    const map = new Map<number, PlanRow>()
    plans.forEach((p) => map.set(p.member_id, p))
    return map
  }, [plans])

  const confirmByMemberId = useMemo(() => {
    const map = new Map<number, ConfirmRow>()
    confirms.forEach((c) => map.set(c.member_id, c))
    return map
  }, [confirms])

  const rows = useMemo(() => {
    return members
      .map((m) => {
        const plan = planByMemberId.get(m.id)
        const confirm = confirmByMemberId.get(m.id)
        const filled = !!(plan && plan.is_filled)
        const confirmed = !!(confirm && confirm.confirmed)
        const goalAchieved =
          typeof confirm?.goal_achieved === 'boolean' ? confirm.goal_achieved : null
        return {
          id: m.id,
          name: m.name,
          team: m.team,
          username: m.username,
          filled,
          confirmed,
          confirmed_at: confirm?.confirmed_at ?? null,
          goal_achieved: goalAchieved,
          action_text: filled ? plan!.action_text : '',
          display_order: plan?.display_order ?? pickupItem?.display_order ?? null,
          major_category: plan?.major_category ?? pickupItem?.major_category ?? '',
          minor_category: plan?.minor_category ?? pickupItem?.minor_category ?? '',
          updated_at: plan?.updated_at ?? null,
        }
      })
      .filter((r) => {
        if (filterTeam && r.team !== filterTeam) return false
        if (filterStatus === 'filled' && !r.filled) return false
        if (filterStatus === 'missing' && r.filled) return false
        if (filterConfirm === 'confirmed' && !r.confirmed) return false
        if (filterConfirm === 'unconfirmed' && r.confirmed) return false
        if (filterGoal === 'achieved' && r.goal_achieved !== true) return false
        if (filterGoal === 'not_achieved' && r.goal_achieved !== false) return false
        if (filterGoal === 'unset' && r.goal_achieved != null) return false
        return true
      })
      .sort((a, b) => {
        if ((a.team || '') !== (b.team || '')) return (a.team || '').localeCompare(b.team || '')
        return a.name.localeCompare(b.name)
      })
  }, [members, planByMemberId, confirmByMemberId, pickupItem, filterTeam, filterStatus, filterConfirm, filterGoal])

  const teams = useMemo(
    () => [...new Set(members.map((m) => m.team).filter(Boolean) as string[])].sort(),
    [members]
  )

  const filledCount = members.filter((m) => planByMemberId.get(m.id)?.is_filled).length
  const confirmedCount = members.filter((m) => confirmByMemberId.get(m.id)?.confirmed).length
  const missingCount = members.length - filledCount

  /** 絞り込み後のメンバー（未対応一覧と件数表示で共通） */
  const filteredMembers = useMemo(() => {
    return members.filter((m) => {
      if (filterTeam && m.team !== filterTeam) return false
      const filled = !!planByMemberId.get(m.id)?.is_filled
      const confirm = confirmByMemberId.get(m.id)
      const confirmed = !!confirm?.confirmed
      const goalAchieved =
        typeof confirm?.goal_achieved === 'boolean' ? confirm.goal_achieved : null
      if (filterStatus === 'filled' && !filled) return false
      if (filterStatus === 'missing' && filled) return false
      if (filterConfirm === 'confirmed' && !confirmed) return false
      if (filterConfirm === 'unconfirmed' && confirmed) return false
      if (filterGoal === 'achieved' && goalAchieved !== true) return false
      if (filterGoal === 'not_achieved' && goalAchieved !== false) return false
      if (filterGoal === 'unset' && goalAchieved != null) return false
      return true
    })
  }, [members, planByMemberId, confirmByMemberId, filterTeam, filterStatus, filterConfirm, filterGoal])

  const actionMissingByTeam = useMemo(() => {
    const map: Record<string, string[]> = {}
    // 「入力済のみ」のときは未入力一覧を出さない
    if (filterStatus === 'filled') return map
    filteredMembers.forEach((m) => {
      if (planByMemberId.get(m.id)?.is_filled) return
      const team = m.team || '未配属'
      if (!map[team]) map[team] = []
      map[team].push(m.name)
    })
    Object.keys(map).forEach((team) => map[team].sort((a, b) => a.localeCompare(b)))
    return map
  }, [filteredMembers, planByMemberId, filterStatus])

  const confirmMissingByTeam = useMemo(() => {
    const map: Record<string, string[]> = {}
    // 「確認済のみ」のときは未確認一覧を出さない
    if (filterConfirm === 'confirmed') return map
    filteredMembers.forEach((m) => {
      if (confirmByMemberId.get(m.id)?.confirmed) return
      const team = m.team || '未配属'
      if (!map[team]) map[team] = []
      map[team].push(m.name)
    })
    Object.keys(map).forEach((team) => map[team].sort((a, b) => a.localeCompare(b)))
    return map
  }, [filteredMembers, confirmByMemberId, filterConfirm])

  const goalUnsetByTeam = useMemo(() => {
    const map: Record<string, string[]> = {}
    if (filterGoal === 'achieved' || filterGoal === 'not_achieved') return map
    filteredMembers.forEach((m) => {
      const goal = confirmByMemberId.get(m.id)?.goal_achieved
      if (typeof goal === 'boolean') return
      const team = m.team || '未配属'
      if (!map[team]) map[team] = []
      map[team].push(m.name)
    })
    Object.keys(map).forEach((team) => map[team].sort((a, b) => a.localeCompare(b)))
    return map
  }, [filteredMembers, confirmByMemberId, filterGoal])

  const filteredActionMissingCount = Object.values(actionMissingByTeam).reduce(
    (sum, names) => sum + names.length,
    0
  )
  const filteredConfirmMissingCount = Object.values(confirmMissingByTeam).reduce(
    (sum, names) => sum + names.length,
    0
  )
  const filteredGoalUnsetCount = Object.values(goalUnsetByTeam).reduce(
    (sum, names) => sum + names.length,
    0
  )
  const showIncompleteBanner =
    filteredActionMissingCount > 0 ||
    filteredConfirmMissingCount > 0 ||
    filteredGoalUnsetCount > 0

  if (loading) {
    return <div>読み込み中...</div>
  }

  return (
    <div className="bg-white rounded-lg shadow p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xl font-bold">
            <i className="fas fa-star mr-2 text-amber-500"></i>取り組み内容
          </h2>
          <p className="text-sm text-gray-600 mt-1">
            翌月の取り組み内容と、月次タブでのピックアップ確認状況を確認できます。
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={exportCSV}
            className="bg-amber-600 hover:bg-amber-700 text-white font-bold py-2 px-4 rounded-lg"
          >
            <i className="fas fa-file-csv mr-2"></i>CSV出力
          </button>
          <button
            onClick={exportPDF}
            className="bg-red-600 hover:bg-red-700 text-white font-bold py-2 px-4 rounded-lg"
            title="心得目標達成表テンプレート形式でPDF出力"
          >
            <i className="fas fa-file-pdf mr-2"></i>PDF出力
          </button>
        </div>
      </div>

      {pickupItem ? (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="font-semibold">現在のピックアップ:</span>{' '}
          {pickupItem.display_order}番 — {pickupItem.major_category} / {pickupItem.minor_category}
          <span className="ml-3 text-amber-800">
            月次確認済{' '}
            <span className="font-bold text-green-700">{confirmedCount}</span>
            {' / '}
            {members.length} 名
          </span>
        </div>
      ) : (
        <div className="mb-4 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-600">
          ピックアップ番号が未設定です。評価項目タブで設定してください。
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-xs text-gray-500 mb-1">年月（取り組み）</label>
          <select
            value={selectedYearMonth}
            onChange={(e) => setSelectedYearMonth(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
          >
            {yearMonths.map((ym) => (
              <option key={ym.year_month} value={ym.year_month}>
                {ym.year_month}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">チーム</label>
          <select
            value={filterTeam}
            onChange={(e) => setFilterTeam(e.target.value)}
            className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
          >
            <option value="">全て</option>
            {teams.map((t) => (
              <option key={t} value={t}>
                チーム{t}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">取り組み入力</label>
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value as 'all' | 'filled' | 'missing')}
            className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
          >
            <option value="all">全て</option>
            <option value="filled">入力済のみ</option>
            <option value="missing">未入力のみ</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">月次確認</label>
          <select
            value={filterConfirm}
            onChange={(e) => setFilterConfirm(e.target.value as 'all' | 'confirmed' | 'unconfirmed')}
            className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
          >
            <option value="all">全て</option>
            <option value="confirmed">確認済のみ</option>
            <option value="unconfirmed">未確認のみ</option>
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">目標達成</label>
          <select
            value={filterGoal}
            onChange={(e) =>
              setFilterGoal(e.target.value as 'all' | 'achieved' | 'not_achieved' | 'unset')
            }
            className="px-3 py-2 border border-gray-300 rounded-lg bg-white text-sm"
          >
            <option value="all">全て</option>
            <option value="achieved">達成のみ</option>
            <option value="not_achieved">未達成のみ</option>
            <option value="unset">未選択のみ</option>
          </select>
        </div>
        <div className="text-sm text-gray-600 pb-2">
          取り組み入力済{' '}
          <span className="font-bold text-green-700">{filledCount}</span>
          {' / '}
          {members.length} 名
          {missingCount > 0 && (
            <span className="ml-2 text-amber-700">
              （未入力 <span className="font-bold">{missingCount}</span> 名）
            </span>
          )}
        </div>
      </div>

      {showIncompleteBanner && (
        <div className="mb-4 p-4 bg-amber-50 border border-amber-200 rounded-lg">
          <h3 className="text-sm font-bold text-amber-900 mb-3">
            <i className="fas fa-exclamation-triangle mr-2"></i>
            未対応一覧（{selectedYearMonth}）
            {(filterTeam ||
              filterStatus !== 'all' ||
              filterConfirm !== 'all' ||
              filterGoal !== 'all') && (
              <span className="ml-2 text-xs font-normal text-amber-700">※絞り込み反映中</span>
            )}
          </h3>
          <div className="space-y-3 text-sm">
            {Object.keys(actionMissingByTeam).sort().map((team) => (
              <div key={`action-${team}`}>
                <span className="font-semibold text-amber-800">チーム{team}</span>
                <span className="text-amber-700"> ・ 取り組み内容未入力: </span>
                <span className="text-amber-900">{actionMissingByTeam[team].join('、')}</span>
              </div>
            ))}
            {Object.keys(confirmMissingByTeam).sort().map((team) => (
              <div key={`confirm-${team}`} className="mt-1">
                <span className="font-semibold text-amber-800">チーム{team}</span>
                <span className="text-amber-700"> ・ 月次未確認: </span>
                <span className="text-amber-900">{confirmMissingByTeam[team].join('、')}</span>
              </div>
            ))}
            {Object.keys(goalUnsetByTeam).sort().map((team) => (
              <div key={`goal-${team}`} className="mt-1">
                <span className="font-semibold text-amber-800">チーム{team}</span>
                <span className="text-amber-700"> ・ 目標達成未選択: </span>
                <span className="text-amber-900">{goalUnsetByTeam[team].join('、')}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="overflow-x-auto border border-gray-200 rounded-lg">
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr className="bg-gray-700 text-white">
              <th className="px-3 py-2 text-left whitespace-nowrap">チーム</th>
              <th className="px-3 py-2 text-left whitespace-nowrap">氏名</th>
              <th className="px-3 py-2 text-left whitespace-nowrap">取り組み</th>
              <th className="px-3 py-2 text-left whitespace-nowrap">月次確認</th>
              <th className="px-3 py-2 text-left whitespace-nowrap">目標達成</th>
              <th className="px-3 py-2 text-left whitespace-nowrap">番号</th>
              <th className="px-3 py-2 text-left min-w-[16rem]">取り組み内容</th>
              <th className="px-3 py-2 text-left whitespace-nowrap">更新日時</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-gray-400">
                  表示するデータがありません
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-t border-gray-200 hover:bg-amber-50/40 align-top">
                  <td className="px-3 py-2 whitespace-nowrap">{row.team || '—'}</td>
                  <td className="px-3 py-2 whitespace-nowrap font-medium">
                    {row.name}
                    <div className="text-xs text-gray-400">{row.username}</div>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                        row.filled ? 'bg-green-100 text-green-700' : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {row.filled ? '入力済' : '未入力'}
                    </span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                        row.confirmed ? 'bg-blue-100 text-blue-700' : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {row.confirmed ? '確認済' : '未確認'}
                    </span>
                    {row.confirmed_at && (
                      <div className="text-[10px] text-gray-500 mt-0.5">
                        {new Date(row.confirmed_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
                        row.goal_achieved === true
                          ? 'bg-green-100 text-green-700'
                          : row.goal_achieved === false
                            ? 'bg-red-100 text-red-700'
                            : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {row.goal_achieved === true
                        ? '達成'
                        : row.goal_achieved === false
                          ? '未達成'
                          : '未選択'}
                    </span>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {row.display_order != null ? `${row.display_order}番` : '—'}
                  </td>
                  <td className="px-3 py-2 whitespace-pre-wrap break-words text-gray-800">
                    {row.filled ? row.action_text : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-xs text-gray-500">
                    {row.updated_at
                      ? new Date(row.updated_at).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })
                      : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
