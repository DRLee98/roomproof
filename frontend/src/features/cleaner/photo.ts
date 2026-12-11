// 사진 올리기 전 처리: 촬영 방식 판정과 크기 줄이기.

import type { CaptureVia } from '../../api/types.ts'

/** "찍기"로 고른 파일이 이보다 오래전에 만들어졌으면 방금 찍은 사진이 아니라고 본다 */
export const LIVE_WINDOW_MS = 2 * 60_000

/**
 * 촬영 방식. 앨범 버튼이면 앨범. 카메라 버튼이어도 파일이 오래됐으면 앨범으로 본다
 * (데스크톱이나 일부 기기는 카메라 대신 파일 선택 창을 연다).
 * 위조를 막는 장치가 아니라 매니저에게 "확인해 볼 사진"을 알려 주는 신호다.
 */
export function captureVia(chosen: CaptureVia, lastModifiedMs: number | undefined, nowMs: number): CaptureVia {
  if (chosen === 'file') return 'file'
  if (!lastModifiedMs) return 'live' // 시각을 모르면 고른 버튼을 믿는다
  return nowMs - lastModifiedMs > LIVE_WINDOW_MS ? 'file' : 'live'
}

/** 휴대폰 원본(수 MB)을 긴 변 maxSide의 JPEG로 줄인다. 브라우저가 못 읽는 형식(HEIC 등)이면 원본 그대로 */
export async function shrinkImage(file: Blob, maxSide = 1600, quality = 0.85): Promise<Blob> {
  if (typeof createImageBitmap !== 'function') return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    if (scale === 1 && file.size < 1_500_000) {
      bitmap.close()
      return file
    }
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
    return blob ?? file
  } catch {
    return file
  }
}
