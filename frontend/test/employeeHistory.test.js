import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'

const sourceUrl = new URL('../src/components/EmployeeHistory.jsx', import.meta.url)

// Regression guard: pagination used to render inside every attempt section and
// inside the collapsed assignment card, so it was duplicated or hidden. Keep a
// single pager outside the history list, visible even when an assignment has
// no attempts.
describe('employee history pagination placement', () => {
  it('renders one pager outside the attempt sections', async () => {
    const source = await readFile(fileURLToPath(sourceUrl), 'utf8')
    const pagers = source.match(/className="user-pagination"/g) || []
    assert.equal(pagers.length, 1, 'history should render exactly one pagination block')

    const attemptStart = source.indexOf('<section className="history-attempt"')
    const attemptEnd = source.indexOf('</section>)}', attemptStart)
    assert.ok(attemptStart > -1 && attemptEnd > attemptStart, 'history attempt section was not found')
    const attemptSection = source.slice(attemptStart, attemptEnd + '</section>)}'.length)
    assert.ok(!attemptSection.includes('user-pagination'), 'pagination must not render inside an attempt section')

    const listStart = source.indexOf('className="employee-history-list"')
    const pagerStart = source.indexOf('className="user-pagination"')
    assert.ok(listStart > -1 && pagerStart > listStart, 'pagination must render after the history list')

    const detailsEnd = source.lastIndexOf('</details>)}')
    assert.ok(detailsEnd > -1 && pagerStart > detailsEnd, 'pagination must render outside the collapsed assignment cards')
  })
})
