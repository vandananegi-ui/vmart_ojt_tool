import { useState } from 'react'
import ConversionApprovals from './ConversionApprovals'

const approvalQueues = [
  { id: 'associate-observations', label: 'Associate OJT', level: 'Store L1 / Final Queue', icon: 'person' },
  { id: 'floor-manager-reviews', label: 'Floor Manager OJT', level: 'Store Manager / ASM L1', icon: 'supervisor_account' },
]

export default function OjtApprovals() {
  const [activeQueue, setActiveQueue] = useState(approvalQueues[0].id)

  return (
    <section style={{ display: 'grid', gap: 18 }} aria-label="OJT approvals">
      <div className="vm-tab-bar" role="tablist" aria-label="OJT approval queues">
        {approvalQueues.map((queue) => {
          const selected = queue.id === activeQueue
          return (
            <button
              key={queue.id}
              id={`ojt-tab-${queue.id}`}
              className={`vm-tab ${selected ? 'is-active' : ''}`}
              role="tab"
              type="button"
              aria-selected={selected}
              aria-controls={`ojt-panel-${queue.id}`}
              onClick={() => setActiveQueue(queue.id)}
            >
              <span className="material-symbols-outlined" aria-hidden="true">{queue.icon}</span>
              <span>{queue.label}</span>
              <small style={{ fontWeight: 500, opacity: 0.78 }}>({queue.level})</small>
            </button>
          )
        })}
      </div>

      <div
        role="tabpanel"
        id={`ojt-panel-${activeQueue}`}
        aria-labelledby={`ojt-tab-${activeQueue}`}
      >
        <ConversionApprovals key={activeQueue} queue={activeQueue} />
      </div>
    </section>
  )
}
