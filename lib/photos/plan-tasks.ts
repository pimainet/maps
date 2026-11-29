import type { TaskType } from '@/lib/task-types'

export const CONTENT_TASKS_PER_PLAN_MIN = 8
export const CONTENT_TASKS_PER_PLAN_MAX = 12

export type PlanTaskLike = {
  title: string
  description?: string
  task_type: TaskType
  priority?: string
  due_date?: string
}

/**
 * Định hình danh sách việc 30 ngày:
 *  - Bài đăng: tối đa 12 việc content (2–3 bài/tuần). Không tự bịa thêm nếu AI trả ít hơn 8.
 *  - Khi kho ảnh Maps bật: bỏ việc "photo" thủ công (luồng duyệt/đăng ảnh lo việc này).
 */
export function shapePlanTasks<T extends PlanTaskLike>(
  tasks: T[],
  opts: { photoGalleryOn?: boolean } = {},
): { kept: T[]; droppedPhoto: number; droppedContent: number } {
  let droppedPhoto = 0
  let droppedContent = 0
  const afterPhotos = opts.photoGalleryOn
    ? tasks.filter((t) => {
        if (t.task_type === 'photo') {
          droppedPhoto += 1
          return false
        }
        return true
      })
    : tasks.slice()

  const content = afterPhotos.filter((t) => t.task_type === 'content')
  const others = afterPhotos.filter((t) => t.task_type !== 'content')
  let keptContent = content
  if (content.length > CONTENT_TASKS_PER_PLAN_MAX) {
    keptContent = spreadKeep(content, CONTENT_TASKS_PER_PLAN_MAX)
    droppedContent = content.length - keptContent.length
  }
  // Giữ thứ tự tương đối: đan content đã giữ với việc khác theo vị trí gốc
  const keepIds = new Set(keptContent.map((_, i) => identity(keptContent[i], i)))
  // Dùng tham chiếu object
  const keepSet = new Set(keptContent as object[])
  const kept: T[] = []
  for (const t of afterPhotos) {
    if (t.task_type === 'content' && !keepSet.has(t)) continue
    kept.push(t)
  }
  void keepIds
  return { kept, droppedPhoto, droppedContent }
}

/** Giữ đều theo hạn (rồi theo vị trí) để 8–12 bài trải trong 30 ngày, không chỉ tuần đầu. */
function spreadKeep<T extends PlanTaskLike>(items: T[], max: number): T[] {
  if (items.length <= max) return items
  const indexed = items.map((item, index) => ({ item, index }))
  indexed.sort((a, b) => {
    const da = a.item.due_date || '9999-12-31'
    const db = b.item.due_date || '9999-12-31'
    if (da !== db) return da.localeCompare(db)
    return a.index - b.index
  })
  const pickedIdx = new Set<number>()
  const n = indexed.length
  if (max === 1) {
    pickedIdx.add(0)
  } else {
    for (let k = 0; k < max; k++) {
      const pos = Math.round((k * (n - 1)) / (max - 1))
      // nếu trùng vì làm tròn, lấy ô trống gần nhất
      let p = pos
      let delta = 1
      while (pickedIdx.has(p) && delta < n * 2) {
        const left = pos - delta
        const right = pos + delta
        if (left >= 0 && !pickedIdx.has(left)) {
          p = left
          break
        }
        if (right < n && !pickedIdx.has(right)) {
          p = right
          break
        }
        delta += 1
      }
      pickedIdx.add(p)
    }
  }
  return indexed.filter((_, i) => pickedIdx.has(i)).sort((a, b) => a.index - b.index).map((x) => x.item)
}

function identity(t: PlanTaskLike, i: number): string {
  return `${t.due_date || ''}|${t.title}|${i}`
}
