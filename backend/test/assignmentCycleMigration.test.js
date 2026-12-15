import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  migrateAssignmentCycles,
  validateAssignmentCycleMigrationTarget,
  verifyConnectedMigrationDatabase,
} from '../src/services/assignmentCycleMigration.js'

const localUri = 'mongodb://127.0.0.1:27017/vmart_digital_ojt'
const cycleIndex = {
  name: 'employeeKey_1_cycleId_1',
  key: { employeeKey: 1, cycleId: 1 },
  unique: true,
  partialFilterExpression: { cycleId: { $type: 'string' } },
}
const employeeIndex = {
  name: 'employeeKey_1',
  key: { employeeKey: 1 },
  unique: true,
}

function validTarget(overrides = {}) {
  return {
    nodeEnv: 'development',
    mongodbUri: localUri,
    expectedDatabase: 'vmart_digital_ojt',
    confirmed: true,
    ...overrides,
  }
}

function makeRecords() {
  return [
    {
      _id: 'assignment-1',
      employeeKey: 'EMP-TEST-1',
      cycleId: null,
      status: 'completed',
      submissionHistory: [{
        status: 'approved',
        responseSnapshot: [{ itemKey: 'q1', rating: 'Always', remarks: 'kept' }],
        assessmentResult: { totalMarks: 2, maxMarks: 2, percentage: 100, outcome: 'Pass' },
        reviews: [{ decision: 'approved', remarks: 'kept' }],
      }],
    },
    {
      _id: 'assignment-2',
      employeeKey: 'EMP-TEST-2',
      status: 'assigned',
      submissionHistory: [],
    },
  ]
}

function clone(value) {
  return structuredClone(value)
}

function makeCollection({
  records = makeRecords(),
  indexes = [{ name: '_id_', key: { _id: 1 } }, employeeIndex],
  failUpdate = false,
  skipUpdatePersistence = false,
  failCreateIndex = false,
  incorrectCreatedIndex = false,
} = {}) {
  const events = []
  const collection = {
    events,
    records,
    indexState: indexes,
    indexes: async () => {
      events.push('indexes')
      return clone(indexes)
    },
    find: (_filter, options = {}) => ({
      toArray: async () => {
        events.push('find')
        const projection = options.projection
        if (!projection) return clone(records)
        return records.map((record) => Object.fromEntries(
          Object.keys(projection)
            .filter((key) => projection[key] && Object.hasOwn(record, key))
            .map((key) => [key, clone(record[key])]),
        ))
      },
    }),
    updateOne: async (filter, update) => {
      events.push('update')
      if (failUpdate) return { modifiedCount: 0 }
      const record = records.find((candidate) => {
        if (candidate._id !== filter._id || candidate.employeeKey !== filter.employeeKey) return false
        if (filter.cycleId && typeof filter.cycleId === 'object' && '$exists' in filter.cycleId) {
          return Object.hasOwn(candidate, 'cycleId') === filter.cycleId.$exists
        }
        return candidate.cycleId === filter.cycleId
      })
      if (!record) return { modifiedCount: 0 }
      if (!skipUpdatePersistence) Object.assign(record, clone(update.$set))
      return { modifiedCount: 1 }
    },
    createIndex: async (key, options) => {
      events.push('createIndex')
      if (failCreateIndex) throw new Error('simulated index build failure')
      indexes.push(incorrectCreatedIndex
        ? { name: options.name, key, unique: false, partialFilterExpression: options.partialFilterExpression }
        : { name: options.name, key, unique: options.unique, partialFilterExpression: options.partialFilterExpression })
      return options.name
    },
    dropIndex: async (name) => {
      events.push(`drop:${name}`)
      const index = indexes.findIndex((entry) => entry.name === name)
      if (index < 0) throw new Error('index not found')
      indexes.splice(index, 1)
    },
  }
  return collection
}

describe('assignment cycle migration safeguards', () => {
  it('requires the exact database name and explicit confirmation', () => {
    assert.throws(() => validateAssignmentCycleMigrationTarget(validTarget({ expectedDatabase: 'other_db' })), /exactly vmart_digital_ojt/)
    assert.throws(() => validateAssignmentCycleMigrationTarget(validTarget({ mongodbUri: 'mongodb://127.0.0.1:27017/other_db' })), /configured database/)
    assert.throws(() => validateAssignmentCycleMigrationTarget(validTarget({ confirmed: false })), /confirmation/)
    assert.throws(() => verifyConnectedMigrationDatabase('other_db'), /Connected database/)
  })

  it('rejects non-development mode and remote MongoDB hosts', () => {
    assert.throws(() => validateAssignmentCycleMigrationTarget(validTarget({ nodeEnv: 'production' })), /development mode/)
    assert.throws(() => validateAssignmentCycleMigrationTarget(validTarget({
      mongodbUri: 'mongodb://db.example.invalid:27017/vmart_digital_ojt',
    })), /loopback MongoDB host/)
  })

  it('stops on duplicate employee/cycle records before writing', async () => {
    const records = makeRecords()
    records[0].cycleId = 'initial'
    records[1].cycleId = 'initial'
    records[1].employeeKey = records[0].employeeKey
    const collection = makeCollection({ records, indexes: [{ name: '_id_', key: { _id: 1 } }, employeeIndex, cycleIndex] })
    await assert.rejects(migrateAssignmentCycles(collection), /Duplicate employee\/cycle/)
    assert.equal(collection.events.includes('update'), false)
    assert.equal(collection.events.some((event) => event.startsWith('drop:')), false)
  })

  it('stops if a conditional backfill does not modify exactly one record', async () => {
    const collection = makeCollection({ failUpdate: true })
    await assert.rejects(migrateAssignmentCycles(collection), /did not update exactly one/)
    assert.equal(collection.events.includes('createIndex'), false)
    assert.equal(collection.events.includes('drop:employeeKey_1'), false)
  })

  it('retains the old index if cycle IDs remain missing after backfill', async () => {
    const collection = makeCollection({ skipUpdatePersistence: true })
    await assert.rejects(migrateAssignmentCycles(collection), /still lack cycle identifiers/)
    assert.equal(collection.events.includes('createIndex'), false)
    assert.equal(collection.events.includes('drop:employeeKey_1'), false)
  })

  it('retains the old index if new-index creation fails', async () => {
    const collection = makeCollection({ failCreateIndex: true })
    await assert.rejects(migrateAssignmentCycles(collection), /simulated index build failure/)
    assert.equal(collection.events.includes('drop:employeeKey_1'), false)
    assert.ok(collection.indexState.some((index) => index.name === employeeIndex.name))
  })

  it('retains the old index if the created index has incorrect properties', async () => {
    const collection = makeCollection({ incorrectCreatedIndex: true })
    await assert.rejects(migrateAssignmentCycles(collection), /unexpected properties/)
    assert.equal(collection.events.includes('drop:employeeKey_1'), false)
  })

  it('verifies backfill and index properties before dropping the old index while preserving history', async () => {
    const collection = makeCollection()
    const before = clone(collection.records)
    const result = await migrateAssignmentCycles(collection)
    assert.equal(result.assignmentCount, 2)
    assert.equal(result.backfilled, 2)
    assert.deepEqual(collection.records.map(({ _id, employeeKey }) => ({ _id, employeeKey })), before.map(({ _id, employeeKey }) => ({ _id, employeeKey })))
    assert.equal(collection.records[0].cycleId, 'legacy:assignment-1')
    assert.equal(collection.records[1].cycleId, 'legacy:assignment-2')
    for (let index = 0; index < before.length; index += 1) {
      const { cycleId: _beforeCycleId, ...beforeData } = before[index]
      const { cycleId: _afterCycleId, ...afterData } = collection.records[index]
      assert.deepEqual(afterData, beforeData)
    }
    const createAt = collection.events.indexOf('createIndex')
    const verifyAt = collection.events.indexOf('indexes', createAt + 1)
    const dropAt = collection.events.indexOf('drop:employeeKey_1')
    assert.ok(createAt >= 0 && verifyAt > createAt && dropAt > verifyAt)
    assert.ok(collection.indexState.some((index) => JSON.stringify(index.key) === JSON.stringify(cycleIndex.key)
      && index.unique === true
      && JSON.stringify(index.partialFilterExpression) === JSON.stringify(cycleIndex.partialFilterExpression)))
    assert.equal(collection.indexState.some((index) => index.name === employeeIndex.name), false)
  })

  it('safely resumes a partially backfilled migration with an existing correct cycle index', async () => {
    const records = makeRecords()
    records[0].cycleId = 'legacy:assignment-1'
    const collection = makeCollection({
      records,
      indexes: [{ name: '_id_', key: { _id: 1 } }, employeeIndex, cycleIndex],
    })
    const result = await migrateAssignmentCycles(collection)
    assert.equal(result.backfilled, 1)
    assert.equal(records[0].cycleId, 'legacy:assignment-1')
    assert.equal(records[1].cycleId, 'legacy:assignment-2')
    assert.equal(collection.events.includes('createIndex'), false)
    assert.equal(collection.events.includes('drop:employeeKey_1'), true)

    const rerun = await migrateAssignmentCycles(collection)
    assert.equal(rerun.backfilled, 0)
    assert.equal(collection.events.filter((event) => event.startsWith('drop:')).length, 1)
    assert.equal(collection.events.includes('createIndex'), false)
  })
})
