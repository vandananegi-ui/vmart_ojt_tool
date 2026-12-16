import { useState } from 'react'
import ConversionApprovals from './ConversionApprovals'

const approvalQueues = [
  { id: 'associate-observations', label: 'Associate OJT', level: 'L1 approval' },
  { id: 'floor-manager-reviews', label: 'Floor Manager OJT', level: 'L1 approval' },
]

export default function OjtApprovals() {
  const [activeQueue, setActiveQueue] = useState(approvalQueues[0].id)
  return <section className="ojt-approvals" aria-label="OJT approvals">
    <div className="approval-tabs" role="tablist" aria-label="OJT approval queues">
      {approvalQueues.map((queue) => {
        const selected = queue.id === activeQueue
        return <button
          key={queue.id}
          id={`ojt-tab-${queue.id}`}
          className={`approval-tab ${selected ? 'is-active' : ''}`}
          role="tab"
          type="button"
          aria-selected={selected}
          aria-controls={`ojt-panel-${queue.id}`}
          onClick={() => setActiveQueue(queue.id)}
        >
          <strong>{queue.label}</strong>
          <span>{queue.level}</span>
        </button>
      })}
    </div>
    <div
      className="approval-tab-panel"
      role="tabpanel"
      id={`ojt-panel-${activeQueue}`}
      aria-labelledby={`ojt-tab-${activeQueue}`}
    >
      <ConversionApprovals key={activeQueue} queue={activeQueue} />
    </div>
  </section>
}
