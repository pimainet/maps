'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import { Check, FileText, Sparkles } from 'lucide-react'
import { Badge, Card } from '@/components/dashboard/shared'
import { useToast } from '@/components/dashboard/toast-context'
import { Details, InfoTip } from '@/components/ui/info-tip'
import { PostPhoto } from '@/components/content/post-photo'

export default function ContentDetailPage() {
  const { showToast } = useToast()
  const params = useParams<{ id: string }>()
  const contentId = params.id

  const [content, setContentData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [finalText, setFinalText] = useState('')
  const [saving, setSaving] = useState(false)
  const [photoInfo, setPhotoInfo] = useState<{
    takes: boolean
    candidates: any[]
    suggestedId: string | null
    selectedId: string | null
    persist: boolean
    libraryOn: boolean
  }>({ takes: false, candidates: [], suggestedId: null, selectedId: null, persist: false, libraryOn: false })

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch(`/api/content/${contentId}`)
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Không tải được bài viết')

        setContentData(data)
        setFinalText(data.final_content || data.ai_content || '')
        setPhotoInfo({
          takes: data.takes_photo !== false && data.channel !== 'gbp_description',
          candidates: Array.isArray(data.photo_candidates) ? data.photo_candidates : [],
          suggestedId: data.suggested_photo_id ?? null,
          selectedId: data.selected_photo_id ?? null,
          persist: !!data.photo_persist,
          libraryOn: !!data.photo_library_on,
        })
      } catch (err: any) {
        setError(err.message || 'Có lỗi xảy ra')
      } finally {
        setLoading(false)
      }
    }
    load()
  }, [contentId])

  async function patch(body: any, successMsg: string) {
    if (!content) return
    setSaving(true)
    try {
      const res = await fetch(`/api/content/${content.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Cập nhật thất bại')
      setContentData(data)
      if (typeof data.final_content === 'string' && data.final_content) {
        setFinalText(data.final_content)
      }
      showToast(successMsg)
    } catch (err: any) {
      showToast(err.message || 'Có lỗi xảy ra')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <Card>
        <div className="empty-note">Đang tải bài viết…</div>
      </Card>
    )
  }

  if (error || !content) {
    return (
      <Card>
        <div className="empty-note error">{error || 'Không tìm thấy bài viết'}</div>
      </Card>
    )
  }

  const isDescription = content.channel === 'gbp_description'
  const showPhoto = !isDescription && photoInfo.takes

  return (
    <>
      <Card className="content-meta">
        <div>
          <div className="title-line">
            <div className="doc-icon large">
              <FileText size={19} />
            </div>
            <div>
              <p className="overline">{isDescription ? 'Giới thiệu doanh nghiệp' : 'Bài đăng Google'}{content.goal ? `: ${content.goal}` : ''}</p>
              <h2>{content.topic || 'Không có tiêu đề'}</h2>
            </div>
          </div>
        </div>
        <Badge status={content.status || 'drafted'} />
      </Card>

      <div className="content-review">
        {content.critic_feedback && (
          <Card className="critic-card">
            <div className="section-head">
              <div>
                <h2>
                  Nhận xét về bài viết
                  <InfoTip>Kiểm tra chất lượng trước khi đăng</InfoTip>
                </h2>
              </div>
            </div>
            <div className="prose">{content.critic_feedback}</div>
          </Card>
        )}

        {content.serp_analysis && (
          <Card>
            <div className="section-head">
              <div>
                <h2>
                  Vì sao bài viết theo hướng này
                  <InfoTip>Phân tích AI làm trước khi viết</InfoTip>
                </h2>
              </div>
              <Sparkles size={18} />
            </div>
            <div className="prose">{content.serp_analysis}</div>
          </Card>
        )}

        {content.ai_content && !isDescription && (
          <Card>
            <div className="section-head">
              <div>
                <h2>
                  Bản nháp đầu tiên
                  <InfoTip>Bản AI viết, chưa chỉnh sửa</InfoTip>
                </h2>
              </div>
            </div>
            <div className="draft-box">{content.ai_content}</div>
          </Card>
        )}

        <Card>
          <div className="section-head">
            <div>
              <h2>
                Bản cuối
              </h2>
            </div>
          </div>
          <div className={showPhoto ? 'final-with-photo' : undefined}>
          {showPhoto && (
            <PostPhoto
              contentId={content.id}
              clientId={content.client_id ?? null}
              candidates={photoInfo.candidates}
              suggestedId={photoInfo.suggestedId}
              selectedId={photoInfo.selectedId}
              persist={photoInfo.persist}
              libraryOn={photoInfo.libraryOn}
            />
          )}
          <div className={showPhoto ? 'final-main' : undefined}>
          <textarea className="final-editor" value={finalText} onChange={(e) => setFinalText(e.target.value)} />
          {isDescription && (
            <p className={`char-count ${finalText.length > 750 ? 'over' : ''}`}>
              {finalText.length}/750 ký tự
            </p>
          )}
          <Details summary={isDescription ? 'Cách cập nhật lên Google' : 'Cách đăng lên Google'}>
            {isDescription
              ? 'Bấm “Sao chép mô tả”, mở hồ sơ Google của đúng cơ sở, vào mục “Giới thiệu doanh nghiệp”, dán đè lên mô tả cũ rồi lưu. Sau đó quay lại đây và bấm “Đã cập nhật trên Google”.'
              : 'Bấm “Sao chép bài”, mở hồ sơ Google của đúng cơ sở, chọn “Thêm bản cập nhật”, dán bài rồi đăng. Sau đó quay lại đây và bấm “Đã đăng trên Google”.'}
          </Details>
          <div className="editor-actions">
            {(() => {
              const isPublished = content.status === 'published'
              const isApproved = content.status === 'approved'
              const approveBtn = (
                <button
                  className="primary-button"
                  disabled={saving || !finalText.trim()}
                  onClick={() =>
                    patch(
                      { final_content: finalText, status: 'approved' },
                      isDescription ? 'Đã duyệt mô tả — có thể copy và cập nhật lên Google' : 'Đã duyệt bài — có thể copy và đăng lên Google'
                    )
                  }
                >
                  <Check size={16} />
                  {isDescription ? 'Duyệt mô tả' : 'Duyệt bài'}
                </button>
              )
              const publishedBtn = (cls: string) => (
                <button
                  className={cls}
                  disabled={saving || !finalText.trim()}
                  onClick={() => {
                    if (!finalText.trim()) {
                      showToast('Chưa có nội dung để lưu')
                      return
                    }
                    const confirmMsg = isDescription
                      ? 'Xác nhận anh/chị đã cập nhật mô tả này lên Google Maps (đúng cơ sở)?'
                      : 'Xác nhận anh/chị đã đăng bài này lên Google Maps (đúng cơ sở)?'
                    if (!window.confirm(confirmMsg)) {
                      return
                    }
                    patch(
                      { final_content: finalText, status: 'published' },
                      isDescription ? 'Đã ghi nhận: mô tả đã cập nhật trên Google' : 'Đã ghi nhận: bài đã đăng trên Google'
                    )
                  }}
                >
                  {isDescription ? 'Đã cập nhật trên Google' : 'Đã đăng trên Google'}
                </button>
              )
              return (
                <>
                  {!isPublished && !isApproved ? approveBtn : null}
                  {isApproved ? publishedBtn('primary-button') : null}
                  <button
                    className="secondary-button"
                    disabled={saving || !finalText.trim()}
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(finalText)
                        showToast(isDescription ? 'Đã sao chép mô tả. Anh/chị dán vào hồ sơ Google của cơ sở.' : 'Đã sao chép bài. Anh/chị dán lên hồ sơ Google của cơ sở.')
                      } catch {
                        showToast('Không copy được. Hãy chọn toàn bộ text và copy thủ công (Ctrl+C).')
                      }
                    }}
                  >
                    {isDescription ? 'Sao chép mô tả' : 'Sao chép bài'}
                  </button>
                  <details className="review-more" style={{ flexBasis: '100%' }}>
                    <summary style={{ cursor: 'pointer', color: 'var(--muted-foreground)', fontSize: 13.5 }}>Thêm</summary>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                      <button className="secondary-button" disabled={saving} onClick={() => patch({ final_content: finalText }, 'Đã lưu chỉnh sửa')}>
                        <Check size={16} />
                        Lưu chỉnh sửa
                      </button>
                      {!isPublished && !isApproved ? publishedBtn('secondary-button') : null}
                    </div>
                  </details>
                </>
              )
            })()}
          </div>
          </div>
          </div>
        </Card>
      </div>
    </>
  )
}
