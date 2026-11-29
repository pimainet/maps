/**
 * Ghép bài viết thật (/api/content) với các việc "ý tưởng" chưa có bài.
 * Danh sách bài PHẢI lấy từ contents — cùng nguồn với số trên trang chủ và menu.
 * Không lọc theo việc còn mở của gói miễn phí: bài đã viết (kể cả việc thứ 4 trở đi) vẫn hiện để duyệt.
 */

export type ContentListItem = {
  id: string
  task_id?: string | null
  client_id?: string
  topic?: string | null
  goal?: string | null
  status?: string | null
  created_at?: string
  channel?: string | null
  isTaskOnly?: boolean
  isDescription?: boolean
  [key: string]: unknown
}

export type ContentTaskItem = {
  id: string
  client_id?: string
  title?: string
  description?: string
  task_type?: string
  created_at?: string
}

export function combineContentsAndIdeaTasks(
  contentItems: ContentListItem[],
  contentTasks: ContentTaskItem[],
): ContentListItem[] {
  const contentByTaskId = new Map<string, ContentListItem>()
  for (const c of contentItems) {
    if (c.task_id) contentByTaskId.set(String(c.task_id), c)
  }
  const taskById = new Map(contentTasks.map((t) => [t.id, t]))

  const posts: ContentListItem[] = contentItems.map((c) => {
    const t = c.task_id ? taskById.get(String(c.task_id)) : undefined
    return {
      ...c,
      isTaskOnly: false,
      isDescription: t?.task_type === 'description_update' || c.channel === 'gbp_description',
    }
  })

  const ideas: ContentListItem[] = contentTasks
    .filter((t) => !contentByTaskId.has(t.id))
    .map((t) => ({
      id: `task-${t.id}`,
      task_id: t.id,
      client_id: t.client_id,
      topic: t.title,
      goal: t.description,
      status: 'idea',
      created_at: t.created_at,
      isTaskOnly: true,
      isDescription: t.task_type === 'description_update',
    }))

  return [...posts, ...ideas].sort(
    (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime(),
  )
}
