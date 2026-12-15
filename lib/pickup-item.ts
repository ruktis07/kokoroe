import { prisma } from '@/lib/prisma'

export const PICKUP_ITEM_SETTING_KEY = 'pickup_item_id'

export type PickupItemInfo = {
  id: number
  display_order: number
  major_category: string
  minor_category: string
}

/**
 * 管理者が設定した心得ピックアップ項目を返す。
 * 未設定・削除済み・テーブル未作成時は null。
 */
export async function getPickupItem(): Promise<PickupItemInfo | null> {
  try {
    const setting = await prisma.appSetting.findUnique({
      where: { key: PICKUP_ITEM_SETTING_KEY },
    })
    if (!setting?.value) return null

    const itemId = parseInt(setting.value, 10)
    if (!Number.isFinite(itemId)) return null

    const item = await prisma.evaluationItem.findUnique({
      where: { id: itemId },
    })
    if (!item) return null

    return {
      id: item.id,
      display_order: item.displayOrder,
      major_category: item.majorCategory,
      minor_category: item.minorCategory,
    }
  } catch {
    // app_settings 未作成・Prisma未再生成時など
    return null
  }
}

/** ピックアップ項目を設定する。itemId が null のときは解除。 */
export async function setPickupItemId(itemId: number | null): Promise<PickupItemInfo | null> {
  if (itemId == null) {
    await prisma.appSetting.deleteMany({
      where: { key: PICKUP_ITEM_SETTING_KEY },
    })
    return null
  }

  const item = await prisma.evaluationItem.findUnique({
    where: { id: itemId },
  })
  if (!item) {
    throw new Error('指定された評価項目が見つかりません')
  }

  await prisma.appSetting.upsert({
    where: { key: PICKUP_ITEM_SETTING_KEY },
    create: { key: PICKUP_ITEM_SETTING_KEY, value: String(itemId) },
    update: { value: String(itemId) },
  })

  return {
    id: item.id,
    display_order: item.displayOrder,
    major_category: item.majorCategory,
    minor_category: item.minorCategory,
  }
}

/** 項目削除時に、その項目がピックアップなら設定を解除する。 */
export async function clearPickupIfItem(itemId: number): Promise<void> {
  try {
    const setting = await prisma.appSetting.findUnique({
      where: { key: PICKUP_ITEM_SETTING_KEY },
    })
    if (setting?.value === String(itemId)) {
      await prisma.appSetting.delete({
        where: { key: PICKUP_ITEM_SETTING_KEY },
      })
    }
  } catch {
    // 設定テーブル未作成時は無視
  }
}
