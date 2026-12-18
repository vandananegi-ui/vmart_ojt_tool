import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'
import { ActionableErrorBanner, PageHeader, StatusBadge } from './UiFeedback'

function localDate(value) {
  return value ? new Date(value).toLocaleString() : ''
}

export default function EmployeeNotifications({ onNavigate }) {
  const [notifications, setNotifications] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyId, setBusyId] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const result = await conversionApi.getMyNotifications({ page })
      setNotifications(Array.isArray(result.notifications) ? result.notifications : [])
      setUnreadCount(result.unreadCount || 0)
      setTotalPages(result.totalPages || 0)
    } catch (cause) {
      setError(cause.message || 'Your notifications could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [page])

  useEffect(() => {
    const task = window.setTimeout(() => { void load() }, 0)
    return () => window.clearTimeout(task)
  }, [load])

  async function markAsRead(notificationId) {
    setBusyId(notificationId)
    setError('')
    try {
      await conversionApi.markNotificationRead(notificationId)
      setNotifications((current) => current.map((notification) => notification._id === notificationId
        ? { ...notification, readAt: new Date().toISOString() }
        : notification))
      setUnreadCount((current) => Math.max(current - 1, 0))
    } catch (cause) {
      setError(cause.message || 'This notification could not be marked as read.')
    } finally {
      setBusyId('')
    }
  }

  return (
    <section style={{ display: 'grid', gap: 18 }} aria-labelledby="employee-notifications-title" aria-live="polite">
      <PageHeader
        eyebrow="In-App Alerts & Reminders"
        titleId="employee-notifications-title"
        title="Notifications"
        subtitle="Stay updated on newly assigned OJT checklists, due-date reminders, returned feedback, and completed approvals."
        actions={
          <>
            {!loading && <StatusBadge status={unreadCount > 0 ? 'pending' : 'active'} label={`${unreadCount} unread`} />}
            {onNavigate && (
              <button type="button" className="vm-btn-primary" onClick={() => onNavigate('my-ojt')}>
                Open My Conversion OJT
              </button>
            )}
          </>
        }
      />

      {loading && <div className="vm-card" role="status">Loading notifications…</div>}
      {!loading && error && (
        <ActionableErrorBanner error={error} context="loading notifications" onRetry={() => void load()} />
      )}
      {!loading && !error && !notifications.length && (
        <div className="vm-card">You are all caught up — no notifications yet.</div>
      )}

      {!loading && !error && notifications.length > 0 && (
        <div style={{ display: 'grid', gap: 10 }}>
          {notifications.map((notification) => {
            const unread = !notification.readAt
            return (
              <article
                key={notification._id}
                className="vm-card"
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  borderColor: unread ? 'var(--primary-border)' : 'var(--border)',
                  background: unread ? 'var(--primary-tint)' : 'var(--bg-surface)',
                }}
              >
                <div style={{ display: 'grid', gap: 4 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{notification.title}</strong>
                    {unread && <StatusBadge status="pending" label="Unread" />}
                  </div>
                  <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-secondary)' }}>{notification.message}</p>
                  <small className="vm-help-text">{localDate(notification.createdAt)}</small>
                </div>
                {unread && (
                  <button
                    type="button"
                    className="vm-btn"
                    disabled={busyId === notification._id}
                    onClick={() => void markAsRead(notification._id)}
                  >
                    {busyId === notification._id ? 'Saving…' : 'Mark as read'}
                  </button>
                )}
              </article>
            )
          })}
        </div>
      )}

      {!loading && !error && totalPages > 1 && (
        <div className="user-pagination">
          <span>Page {page} of {totalPages}</span>
          <div>
            <button className="retry-button" type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
            <button className="retry-button" type="button" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
          </div>
        </div>
      )}
    </section>
  )
}
