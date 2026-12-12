// Logic thuần cho màn hình chờ kiểm tra hồ sơ (không phụ thuộc React để test được).

/** Giây bắt đầu của từng giai đoạn (ước tính theo thời gian chờ điển hình). */
export const STEP_STARTS = [0, 14, 38] as const

export function auditStepAt(elapsedSec: number): number {
  let step = 0
  STEP_STARTS.forEach((s, i) => {
    if (elapsedSec >= s) step = i
  })
  return step
}

/** 0–92%: tiến nhanh lúc đầu rồi chậm dần; không chạm 100% khi chưa có kết quả. */
export function auditProgressPct(elapsedSec: number): number {
  return Math.min(92, Math.round(100 * (1 - Math.exp(-Math.max(0, elapsedSec) / 42))))
}
