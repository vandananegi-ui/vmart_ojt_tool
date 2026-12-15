import { useCallback, useEffect, useState } from 'react'
import { conversionApi } from '../services/api'

function localDate(value) {
  return value ? new Date(value).toLocaleString() : ''
}

export default function EmployeeNotifications() {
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

  return <section className="employee-notifications" aria-labelledby="employee-notifications-title" aria-live="polite">
    <header className="role-catalog-heading">
      <div>
        <p className="eyebrow">Employee workspace</p>
        <h2 id="employee-notifications-title">Notifications</h2>
        <p className="role-catalog-copy">Application notifications for your own OJT assignments and review events. No email, SMS, or push delivery is configured.</p>
      </div>
      {!loading && <span className="role-chip">{unreadCount} unread</span>}
    </header>
    {loading && <div className="role-catalog-state" role="status">Loading notifications…</div>}
    {!loading && error && <div className="role-catalog-state role-catalog-error" role="alert"><span>{error}</span><button className="retry-button" onClick={() => void load()}>Retry</button></div>}
    {!loading && !error && !notifications.length && <div className="role-catalog-state">You have no OJT notifications.</div>}
    {!loading && !error && notifications.length > 0 && <ul className="employee-notification-list">
      {notifications.map((notification) => <li className={notification.readAt ? '' : 'notification-unread'} key={notification._id}>
        <div>
          <strong>{notification.title}</strong>
          <p>{notification.message}</p>
          <small>{localDate(notification.createdAt)}</small>
        </div>
        {!notification.readAt && <button className="retry-button" disabled={busyId === notification._id} onClick={() => void markAsRead(notification._id)}>
          {busyId === notification._id ? 'Saving…' : 'Mark as read'}
        </button>}
      </li>)}
    </ul>}
    {!loading && !error && totalPages > 1 && <div className="user-pagination">
      <span>Page {page} of {totalPages}</span>
      <div>
        <button className="retry-button" type="button" disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Previous</button>
        <button className="retry-button" type="button" disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)}>Next</button>
      </div>
    </div>}
  </section>
}
