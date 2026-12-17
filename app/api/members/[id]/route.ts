import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdmin } from '@/lib/auth'

export async function PUT(
  request: NextRequest,
  { params: paramsPromise }: { params: Promise<{ id: string }> }
) {
  const params = await paramsPromise;
  try {
    await requireAdmin()

    const id = parseInt(params.id)
    const { name, team } = await request.json()

    // team は未配属（null）を許容。空文字なども null に正規化する。
    const normalizedTeam = team ? team : null

    await prisma.member.update({
      where: { id },
      data: { name, team: normalizedTeam },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    if (error.message === '認証が必要です' || error.message === '管理者権限が必要です') {
      return NextResponse.json(
        { error: error.message },
        { status: error.message.includes('管理者') ? 403 : 401 }
      )
    }
    return NextResponse.json(
      { error: 'メンバーの更新に失敗しました' },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: NextRequest,
  { params: paramsPromise }: { params: Promise<{ id: string }> }
) {
  const params = await paramsPromise;
  try {
    await requireAdmin()

    const id = parseInt(params.id)

    // 管理者自身は削除できない
    if (id === 1) {
      return NextResponse.json(
        { error: '管理者アカウントは削除できません' },
        { status: 400 }
      )
    }

    await prisma.member.delete({
      where: { id },
    })

    return NextResponse.json({ success: true })
  } catch (error: any) {
    if (error.message === '認証が必要です' || error.message === '管理者権限が必要です') {
      return NextResponse.json(
        { error: error.message },
        { status: error.message.includes('管理者') ? 403 : 401 }
      )
    }
    return NextResponse.json(
      { error: 'メンバーの削除に失敗しました' },
      { status: 500 }
    )
  }
}
