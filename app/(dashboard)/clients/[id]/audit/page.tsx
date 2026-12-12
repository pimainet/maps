'use client'

import { useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { Card } from '@/components/dashboard/shared'
import { useToast } from '@/components/dashboard/toast-context'
import { parseAuditResult } from '@/lib/audit-parse'
import { AuditResultView } from '@/components/dashboard/audit-result-view'
import { AdviceCard } from '@/components/dashboard/advice-card'
import { buildScoreOverride, type AuditComparison } from '@/components/dashboard/audit-report-extras'
import type { AuditReport } from '@/lib/audit-engine'
import { LockedCard, UpgradeBanner } from '@/components/dashboard/upgrade-prompt'
import type { SnapshotSummary } from '@/lib/gbp-audit-fields'
import { formatAuditDate, legacyAuditNotice, storedAuditKind, type StoredAuditKind } from '@/lib/audit-legacy'
import { SectionTitle } from '@/components/ui/info-tip'
import { AuditProgress } from '@/components/dashboard/audit-progress'

type DataInfo = {
  origin: 'cache' | 'live' | 'stored_after_failure'
  captured_at: string | null
  summary: SnapshotSummary
}

const ORIGIN_NOTE: Record<DataInfo['origin'], string> = {
  live: 'Vừa lấy từ Google Maps',
  cache: 'Dùng lại dữ liệu vừa lấy ít phút trước',
  stored_after_failure: 'Lần lấy mới thất bại — đang dùng dữ liệu đã lưu, có thể đã cũ',
}

export default function ClientAuditPage() {
  const router = useRouter()
  const { showToast } = useToast()
  const params = useParams<{ id: string }>()
  const clientId = params.id

  const [client, setClient] = useState<any>(null)
  const [loadingClient, setLoadingClient] = useState(true)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<string | null>(null)
  const [dataInfo, setDataInfo] = useState<DataInfo | null>(null)
  // Kết quả có cấu trúc của engine hiện tại; null khi đang xem audit kiểu cũ (chỉ có văn bản, điểm đọc từ văn bản).
  const [report, setReport] = useState<AuditReport | null>(null)
  const [comparison, setComparison] = useState<AuditComparison | null>(null)
  // Phần bị khoá theo gói (server tự cắt; đây chỉ để hiện thẻ "Mở khoá").
  const [locks, setLocks] = useState<{ plan: string; locked_actions: number; locked_secondary: number; locked_drafts: number } | null>(null)
  // Audit đã lưu đang được xem (chưa bấm chạy lần mới): 'legacy' = audit kiểu cũ, chỉ đọc.
  const [stored, setStored] = useState<{ kind: StoredAuditKind; createdAt: string | null } | null>(null)
  const outputLanguage = 'Tiếng Việt'
  const [note, setNote] = useState('')
  // Ngày lần kiểm tra trước (nếu đã có), giữ lại khi đang chạy lần mới để màn hình chờ hiện được.
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null)

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch('/api/clients')
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Không tải được dữ liệu')
        const found = (Array.isArray(data) ? data : []).find((c: any) => c.id === clientId)
        if (!found) throw new Error('Không tìm thấy doanh nghiệp này')
        setClient(found)
        // Hiện lại audit gần nhất đã lưu (kể cả audit kiểu cũ), chỉ đọc. Lỗi ở đây không chặn việc chạy audit mới.
        try {
          const ar = await fetch(`/api/audit?client_id=${encodeURIComponent(clientId)}`)
          const row = ar.ok ? await ar.json().catch(() => null) : null
          const kind = storedAuditKind(row)
          if (row && kind && typeof row.audit_result === 'string' && row.audit_result.trim()) {
            setResult(row.audit_result)
            setReport(kind === 'v2' ? row.checks_json : null)
            setLocks(row.locks || null)
            setStored({ kind, createdAt: row.created_at || null })
            setLastCheckedAt(row.created_at ? formatAuditDate(row.created_at) : null)
          }
        } catch {
          /* bỏ qua */
        }
      } catch (err: any) {
        setError(err.message || 'Có lỗi xảy ra')
      } finally {
        setLoadingClient(false)
      }
    }
    load()
  }, [clientId])

  async function handleRunAudit() {
    if (!client) return
    setError('')
    setRunning(true)
    setResult(null)
    setDataInfo(null)
    setReport(null)
    setComparison(null)
    setStored(null)
    try {
      const res = await fetch('/api/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: client.id, output_language: outputLanguage, additional_info: note }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const reason = data?.data?.source_error ? ` Chi tiết: ${data.data.source_error}` : ''
        throw new Error((data.error || 'Chưa kiểm tra được hồ sơ. Thử lại sau ít phút.') + reason)
      }
      setResult(data.audit_result || '')
      setDataInfo(data.data || null)
      setReport(data.report || null)
      setComparison(data.comparison || null)
      setLocks(data.locks || null)
      showToast('Đã kiểm tra xong hồ sơ')
    } catch (err: any) {
      setError(err.message || 'Có lỗi xảy ra')
    } finally {
      setRunning(false)
    }
  }

  if (loadingClient) {
    return (
      <Card>
        <div className="empty-note">Đang tải…</div>
      </Card>
    )
  }
  if (!client) {
    return (
      <Card>
        <div className="empty-note error">{error || 'Không tìm thấy doanh nghiệp này'}</div>
      </Card>
    )
  }

  const summary = dataInfo?.summary

  return (
    <>
      <Card>
        <SectionTitle
          title={client.name}
          info="Hệ thống tự lấy hồ sơ hiện tại trên Google Maps rồi mới kiểm tra — bạn không cần nhập số liệu."
        />

        <details className="audit-note-fold" style={{ marginTop: 12 }}>
          <summary style={{ cursor: 'pointer', color: 'var(--muted-foreground)', fontSize: 13.5 }}>Ghi chú thêm (không bắt buộc)</summary>
          <label className="field wide" style={{ marginTop: 8 }}>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={2000}
              placeholder="Điều Google Maps không cho thấy, ví dụ: vừa đổi địa chỉ, đang chạy khuyến mãi…"
            />
          </label>
        </details>

        {error && (
          <div style={{ color: 'var(--danger)', background: 'var(--danger-soft)', padding: 12, borderRadius: 8, marginTop: 12 }}>
            {error}
          </div>
        )}

        <div style={{ marginTop: 16, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button className="primary-button" onClick={handleRunAudit} disabled={running}>
            {running && <Loader2 size={16} className="animate-spin" />}
            {running ? 'Đang kiểm tra…' : 'Kiểm tra hồ sơ'}
          </button>
          <button className="secondary-button" onClick={() => router.push(`/clients/${client.id}/plan`)}>
            Xem kế hoạch hiện tại
          </button>
        </div>

        {summary && dataInfo && (
          <div role="status" style={{ marginTop: 16, padding: 12, borderRadius: 8, background: 'rgb(255 255 255 / 0.04)', border: '1px solid var(--border)', fontSize: 13 }}>
            <strong>Dữ liệu Google Maps đã dùng</strong>
            <p style={{ margin: '6px 0' }}>
              {ORIGIN_NOTE[dataInfo.origin]}
              {dataInfo.captured_at ? ` · ${new Date(dataInfo.captured_at).toLocaleString('vi-VN')}` : ''}
            </p>
            <p style={{ margin: '6px 0' }}>
              {summary.rating != null ? `${summary.rating}★` : 'Chưa có sao'} · {summary.review_count ?? 0} đánh giá (đọc{' '}
              {summary.reviews_loaded} mới nhất) · Bài đăng: {summary.posts_count} · Mô tả:{' '}
              {summary.has_description ? 'có' : 'chưa đọc được'} · Giờ mở cửa: {summary.has_hours ? 'có' : 'chưa đọc được'}
            </p>
            {summary.unread.length > 0 && <p style={{ margin: '6px 0' }}>Chưa lấy được: {summary.unread.join(', ')}</p>}
            {summary.warnings.length > 0 && <p style={{ margin: '6px 0' }}>Lưu ý: {summary.warnings.join(' · ')}</p>}
          </div>
        )}
      </Card>

      {running && <AuditProgress name={client.name} subtitle={[client.industry, client.area].filter(Boolean).join(' · ')} lastCheckedAt={lastCheckedAt} />}

      {result && (
        <>
          {stored && (
            <div role="status" style={{ marginTop: 8, padding: 12, borderRadius: 8, background: 'rgb(255 255 255 / 0.04)', border: '1px solid var(--border)', fontSize: 13 }}>
              {stored.kind === 'legacy'
                ? legacyAuditNotice(stored.createdAt)
                : `Kết quả kiểm tra gần nhất${stored.createdAt ? `, ngày ${formatAuditDate(stored.createdAt)}` : ''}. Bấm "Kiểm tra hồ sơ" để cập nhật.`}
            </div>
          )}
          <div className="section-head" style={{ marginTop: 8 }}>
            <div />
            <button className="primary-button" onClick={() => router.push(`/clients/${client.id}/plan?start=1`)}>
              Tạo kế hoạch làm việc
            </button>
          </div>
          <AuditResultView
            audit={parseAuditResult(result, {
              name: client.name,
              industry: client.industry,
              area: client.area,
              mapsUrl: client.gbp_link,
            })}
            rawFallback={result}
            recommendations={report?.advice ? <AdviceCard advice={report.advice} /> : undefined}
            scoreOverride={report ? buildScoreOverride(report, comparison) : undefined}
          />
          {locks && locks.plan === 'free' && locks.locked_actions + locks.locked_secondary + locks.locked_drafts > 0 && (
            <>
              <UpgradeBanner show lockedCount={locks.locked_actions + locks.locked_secondary + locks.locked_drafts} onIntent="after-first-audit" />
              {locks.locked_actions > 0 && <LockedCard title={`Còn ${locks.locked_actions} việc cần làm ngay`} note="Mở khoá để xem đủ danh sách việc 7–14 ngày." />}
              {locks.locked_drafts > 0 && <LockedCard title="Mô tả mẫu cho quán" note="Bản nháp viết từ chính dữ liệu hồ sơ, sẵn sàng dán lên Google." />}
              {locks.locked_secondary > 0 && <LockedCard title={`${locks.locked_secondary} danh mục phụ nên thêm`} note="Kèm bằng chứng từ các quán đang đứng đầu." />}
            </>
          )}
        </>
      )}
    </>
  )
}
