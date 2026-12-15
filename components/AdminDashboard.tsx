'use client'

import { useState, useEffect, type ReactNode } from 'react'
import dynamic from 'next/dynamic'

const MembersTab = dynamic(() => import('@/components/admin/MembersTab'))
const ItemsTab = dynamic(() => import('@/components/admin/ItemsTab'))
const PeriodsTab = dynamic(() => import('@/components/admin/PeriodsTab'))
const AdjustmentsTab = dynamic(() => import('@/components/admin/AdjustmentsTab'))
const PickupActionsTab = dynamic(() => import('@/components/admin/PickupActionsTab'))
const TabViewLogsTab = dynamic(() => import('@/components/admin/TabViewLogsTab'))
const SettingsTab = dynamic(() => import('@/components/user/SettingsTab'))

interface User {
  id: number
  username: string
  name: string
  team: string | null
  role: string
}

interface AdminDashboardProps {
  user: User
  onLogout: () => void
}

type Tab = 'members' | 'items' | 'periods' | 'adjustments' | 'pickup-actions' | 'summary-monthly' | 'settings'

export default function AdminDashboard({ user, onLogout }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<Tab>('members')
  const [loading, setLoading] = useState(false)
  // 一度でも開いたタブを記録。display:none で隠すことで再フェッチを避ける（タブ移動時の読み込み待ち対策）。
  const [visitedTabs, setVisitedTabs] = useState<Set<Tab>>(() => new Set<Tab>(['members']))

  useEffect(() => {
    setVisitedTabs(prev => (prev.has(activeTab) ? prev : new Set(prev).add(activeTab)))
  }, [activeTab])

  // 最初のタブが表示されたあと、裏で他のタブもマウントしてデータをプリフェッチ
  useEffect(() => {
    const prefetchAll = () => {
      setVisitedTabs(prev => {
        if (prev.size >= 7) return prev
        const next = new Set(prev)
        next.add('items')
        next.add('periods')
        next.add('adjustments')
        next.add('pickup-actions')
        next.add('summary-monthly')
        next.add('settings')
        return next
      })
    }
    const ric = (window as any).requestIdleCallback as
      | ((cb: () => void, opts?: { timeout: number }) => number)
      | undefined
    if (typeof ric === 'function') {
      const id = ric(prefetchAll, { timeout: 2500 })
      return () => {
        const cic = (window as any).cancelIdleCallback as ((id: number) => void) | undefined
        cic?.(id)
      }
    }
    const timer = setTimeout(prefetchAll, 1500)
    return () => clearTimeout(timer)
  }, [])

  const renderTabPanel = (tab: Tab, content: ReactNode) => {
    if (!visitedTabs.has(tab)) return null
    return (
      <div
        key={tab}
        style={{ display: activeTab === tab ? undefined : 'none' }}
        aria-hidden={activeTab !== tab}
      >
        {content}
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {loading && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
          <div className="bg-white p-6 rounded-lg shadow-xl">
            <i className="fas fa-spinner fa-spin text-4xl text-blue-500"></i>
            <p className="mt-4 text-gray-700">読み込み中...</p>
          </div>
        </div>
      )}

      <nav className="bg-white shadow-lg sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-3 sm:px-4 py-3 sm:py-4">
          <div className="flex justify-between items-center gap-2">
            <div className="flex items-center gap-2 sm:gap-4 min-w-0">
              <i className="fas fa-user-shield text-xl sm:text-2xl text-blue-500 flex-shrink-0"></i>
              <div className="min-w-0">
                <h1 className="text-base sm:text-xl font-bold text-gray-800 truncate">管理者</h1>
                <p className="text-xs sm:text-sm text-gray-600 truncate">{user.name}さん</p>
              </div>
            </div>
            <button
              onClick={onLogout}
              className="text-red-500 hover:text-red-700 active:opacity-80 py-2 px-3 touch-manipulation min-h-[44px] flex items-center"
            >
                <i className="fas fa-sign-out-alt sm:mr-2"></i>
                <span className="hidden sm:inline">ログアウト</span>
              </button>
          </div>
        </div>
      </nav>

      <div className="max-w-7xl mx-auto px-3 sm:px-4 py-4 sm:py-8">
        <div className="mb-4 sm:mb-6 overflow-x-auto -mx-3 sm:mx-0 px-3 sm:px-0 border-b border-gray-200">
          <div className="flex gap-0 min-w-max sm:min-w-0 sm:flex-wrap">
            <button
              onClick={() => setActiveTab('members')}
              className={`px-3 sm:px-6 py-3 font-semibold whitespace-nowrap touch-manipulation min-h-[48px] border-b-2 -mb-px ${
                activeTab === 'members'
                  ? 'border-blue-500 text-blue-500'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <i className="fas fa-users mr-1 sm:mr-2"></i>メンバー
            </button>
            <button
              onClick={() => setActiveTab('items')}
              className={`px-3 sm:px-6 py-3 font-semibold whitespace-nowrap touch-manipulation min-h-[48px] border-b-2 -mb-px ${
                activeTab === 'items'
                  ? 'border-blue-500 text-blue-500'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <i className="fas fa-list mr-1 sm:mr-2"></i>評価項目
            </button>
            <button
              onClick={() => setActiveTab('periods')}
              className={`px-3 sm:px-6 py-3 font-semibold whitespace-nowrap touch-manipulation min-h-[48px] border-b-2 -mb-px ${
                activeTab === 'periods'
                  ? 'border-blue-500 text-blue-500'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <i className="fas fa-calendar-check mr-1 sm:mr-2"></i>期間
            </button>
            <button
              onClick={() => setActiveTab('adjustments')}
              className={`px-3 sm:px-6 py-3 font-semibold whitespace-nowrap touch-manipulation min-h-[48px] border-b-2 -mb-px ${
                activeTab === 'adjustments'
                  ? 'border-blue-500 text-blue-500'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <i className="fas fa-edit mr-1 sm:mr-2"></i>採点調整
            </button>
            <button
              onClick={() => setActiveTab('pickup-actions')}
              className={`px-3 sm:px-6 py-3 font-semibold whitespace-nowrap touch-manipulation min-h-[48px] border-b-2 -mb-px ${
                activeTab === 'pickup-actions'
                  ? 'border-blue-500 text-blue-500'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <i className="fas fa-star mr-1 sm:mr-2"></i>取り組み
            </button>
            <button
              onClick={() => setActiveTab('summary-monthly')}
              className={`px-3 sm:px-6 py-3 font-semibold whitespace-nowrap touch-manipulation min-h-[48px] border-b-2 -mb-px ${
                activeTab === 'summary-monthly'
                  ? 'border-blue-500 text-blue-500'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <i className="fas fa-history mr-1 sm:mr-2"></i>集計ログ
            </button>
            <button
              onClick={() => setActiveTab('settings')}
              className={`px-3 sm:px-6 py-3 font-semibold whitespace-nowrap touch-manipulation min-h-[48px] border-b-2 -mb-px ${
                activeTab === 'settings'
                  ? 'border-blue-500 text-blue-500'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              <i className="fas fa-cog mr-1 sm:mr-2"></i>設定
            </button>
          </div>
        </div>

        <div>
          {renderTabPanel('members', <MembersTab />)}
          {renderTabPanel('items', <ItemsTab />)}
          {renderTabPanel('periods', <PeriodsTab />)}
          {renderTabPanel('adjustments', <AdjustmentsTab />)}
          {renderTabPanel('pickup-actions', <PickupActionsTab />)}
          {renderTabPanel('summary-monthly', <TabViewLogsTab />)}
          {renderTabPanel('settings', <SettingsTab />)}
        </div>
      </div>
    </div>
  )
}
