const TARGET_DATABASE = 'vmart_digital_ojt'
const LEGACY_INDEX_NAME = 'employeeKey_1'
const CYCLE_INDEX_NAME = 'employeeKey_1_cycleId_1'
const CYCLE_INDEX_KEY = [['employeeKey', 1], ['cycleId', 1]]
const LEGACY_INDEX_KEY = [['employeeKey', 1]]
const CYCLE_PARTIAL_FILTER = { cycleId: { $type: 'string' } }

export class AssignmentCycleMigrationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AssignmentCycleMigrationError'
  }
}

function indexKey(index) {
  return index?.key && typeof index.key === 'object'
    ? Object.entries(index.key)
    : []
}

function hasExpectedCycleIndex(index) {
  return index?.name === CYCLE_INDEX_NAME
    && index.unique === true
    && JSON.stringify(indexKey(index)) === JSON.stringify(CYCLE_INDEX_KEY)
    && JSON.stringify(index.partialFilterExpression) === JSON.stringify(CYCLE_PARTIAL_FILTER)
}

function hasExpectedLegacyIndex(index) {
  return index?.name === LEGACY_INDEX_NAME
    && index.unique === true
    && JSON.stringify(indexKey(index)) === JSON.stringify(LEGACY_INDEX_KEY)
    && !index.partialFilterExpression
}

function isMissingCycleId(cycleId) {
  return cycleId === null || cycleId === undefined
    || (typeof cycleId === 'string' && cycleId.trim() === '')
}

function recordId(record) {
  if (!record?._id || typeof record._id.toString !== 'function') {
    throw new AssignmentCycleMigrationError('An assignment is missing its stable identifier.')
  }
  return record._id.toString()
}

function recordIdentity(records) {
  return new Map(records.map((record) => [recordId(record), record.employeeKey]))
}

function assertUniqueCycles(records) {
  const seen = new Set()
  for (const record of records) {
    if (isMissingCycleId(record.cycleId)) continue
    if (typeof record.cycleId !== 'string') {
      throw new AssignmentCycleMigrationError('An assignment has an invalid cycle identifier.')
    }
    const pair = JSON.stringify([record.employeeKey, record.cycleId])
    if (seen.has(pair)) {
      throw new AssignmentCycleMigrationError('Duplicate employee/cycle assignments must be resolved before migration.')
    }
    seen.add(pair)
  }
}

function assertGeneratedCyclesDoNotConflict(records) {
  const existing = new Set()
  for (const record of records) {
    if (!isMissingCycleId(record.cycleId)) {
      existing.add(JSON.stringify([record.employeeKey, record.cycleId]))
    }
  }
  for (const record of records) {
    if (!isMissingCycleId(record.cycleId)) continue
    const generated = `legacy:${recordId(record)}`
    if (existing.has(JSON.stringify([record.employeeKey, generated]))) {
      throw new AssignmentCycleMigrationError('A generated legacy cycle identifier conflicts with an existing cycle.')
    }
  }
}

function verifyAssignmentIdentity(before, after) {
  const beforeIdentity = recordIdentity(before)
  const afterIdentity = recordIdentity(after)
  if (beforeIdentity.size !== afterIdentity.size) {
    throw new AssignmentCycleMigrationError('The assignment count changed during migration.')
  }
  for (const [id, employeeKey] of beforeIdentity) {
    if (!afterIdentity.has(id) || afterIdentity.get(id) !== employeeKey) {
      throw new AssignmentCycleMigrationError('An assignment identifier or employee key changed during migration.')
    }
  }
}

function verifyNoMissingCycles(records) {
  if (records.some((record) => isMissingCycleId(record.cycleId))) {
    throw new AssignmentCycleMigrationError('Some assignments still lack cycle identifiers; the legacy index will be retained.')
  }
}

function findAndVerifyIndexes(indexes) {
  const namedLegacy = indexes.find((index) => index.name === LEGACY_INDEX_NAME)
  if (namedLegacy && !hasExpectedLegacyIndex(namedLegacy)) {
    throw new AssignmentCycleMigrationError('The employee-only index does not match the expected unique index.')
  }

  const legacyCandidates = indexes.filter((index) => index.unique === true
    && JSON.stringify(indexKey(index)) === JSON.stringify(LEGACY_INDEX_KEY))
  if (legacyCandidates.length > 1) {
    throw new AssignmentCycleMigrationError('Multiple unique employee-only indexes exist; resolve them before migration.')
  }
  const legacyIndex = legacyCandidates[0] || null
  if (legacyIndex && !hasExpectedLegacyIndex(legacyIndex)) {
    throw new AssignmentCycleMigrationError('The employee-only index does not match the expected unique index.')
  }

  const namedCycle = indexes.find((index) => index.name === CYCLE_INDEX_NAME)
  if (namedCycle && !hasExpectedCycleIndex(namedCycle)) {
    throw new AssignmentCycleMigrationError('The employee/cycle index exists with unexpected properties.')
  }

  const cycleCandidates = indexes.filter((index) => JSON.stringify(indexKey(index)) === JSON.stringify(CYCLE_INDEX_KEY))
  if (cycleCandidates.length > 1
    || (cycleCandidates.length === 1 && !hasExpectedCycleIndex(cycleCandidates[0]))) {
    throw new AssignmentCycleMigrationError('The employee/cycle index does not match the expected unique index.')
  }

  return { legacyIndex, cycleIndex: cycleCandidates[0] || null }
}

export function validateAssignmentCycleMigrationTarget({
  nodeEnv,
  mongodbUri,
  expectedDatabase,
  confirmed,
}) {
  if (!confirmed) {
    throw new AssignmentCycleMigrationError('Explicit cycle migration confirmation is required.')
  }
  if (expectedDatabase !== TARGET_DATABASE) {
    throw new AssignmentCycleMigrationError(`The target database must be exactly ${TARGET_DATABASE}.`)
  }
  if (nodeEnv !== 'development') {
    throw new AssignmentCycleMigrationError('Cycle migration is restricted to development mode.')
  }

  let databaseUrl
  try {
    databaseUrl = new URL(mongodbUri)
  } catch {
    throw new AssignmentCycleMigrationError('MongoDB configuration is invalid.')
  }
  if (!['mongodb:', 'mongodb+srv:'].includes(databaseUrl.protocol)) {
    throw new AssignmentCycleMigrationError('MongoDB configuration must use a MongoDB URI.')
  }
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(databaseUrl.hostname.toLowerCase())) {
    throw new AssignmentCycleMigrationError('Cycle migration is restricted to a loopback MongoDB host.')
  }
  let configuredDatabase
  try {
    configuredDatabase = decodeURIComponent(databaseUrl.pathname.replace(/^\//, ''))
  } catch {
    throw new AssignmentCycleMigrationError('MongoDB database name is invalid.')
  }
  if (configuredDatabase !== TARGET_DATABASE) {
    throw new AssignmentCycleMigrationError(`The configured database must be exactly ${TARGET_DATABASE}.`)
  }
}

export function verifyConnectedMigrationDatabase(actualDatabase) {
  if (actualDatabase !== TARGET_DATABASE) {
    throw new AssignmentCycleMigrationError(`Connected database must be exactly ${TARGET_DATABASE}.`)
  }
}

export async function migrateAssignmentCycles(collection) {
  const initialIndexes = await collection.indexes()
  const { legacyIndex, cycleIndex } = findAndVerifyIndexes(initialIndexes)
  const projection = { _id: 1, employeeKey: 1, cycleId: 1 }
  const before = await collection.find({}, { projection }).toArray()
  for (const record of before) {
    recordId(record)
    if (typeof record.employeeKey !== 'string' || record.employeeKey.trim() === '') {
      throw new AssignmentCycleMigrationError('An assignment is missing its employee key.')
    }
    if (!isMissingCycleId(record.cycleId) && typeof record.cycleId !== 'string') {
      throw new AssignmentCycleMigrationError('An assignment has an invalid cycle identifier.')
    }
  }
  assertUniqueCycles(before)
  assertGeneratedCyclesDoNotConflict(before)

  let backfilled = 0
  for (const assignment of before) {
    if (!isMissingCycleId(assignment.cycleId)) continue
    const id = recordId(assignment)
    const filter = { _id: assignment._id, employeeKey: assignment.employeeKey }
    if (Object.hasOwn(assignment, 'cycleId')) {
      filter.cycleId = assignment.cycleId
    } else {
      filter.cycleId = { $exists: false }
    }
    const result = await collection.updateOne(
      filter,
      { $set: { cycleId: `legacy:${id}` } },
    )
    if (result.modifiedCount !== 1) {
      throw new AssignmentCycleMigrationError('A conditional cycle-ID backfill did not update exactly one assignment; the legacy index will be retained.')
    }
    backfilled += 1
  }

  const afterBackfill = await collection.find({}, { projection }).toArray()
  verifyAssignmentIdentity(before, afterBackfill)
  verifyNoMissingCycles(afterBackfill)
  assertUniqueCycles(afterBackfill)

  if (!cycleIndex) {
    await collection.createIndex(
      { employeeKey: 1, cycleId: 1 },
      {
        unique: true,
        partialFilterExpression: CYCLE_PARTIAL_FILTER,
        name: CYCLE_INDEX_NAME,
      },
    )
  }
  const verifiedIndexes = await collection.indexes()
  const verified = findAndVerifyIndexes(verifiedIndexes)
  if (!verified.cycleIndex) {
    throw new AssignmentCycleMigrationError('The employee/cycle unique index could not be verified; the legacy index will be retained.')
  }

  if (verified.legacyIndex) {
    await collection.dropIndex(verified.legacyIndex.name)
  }
  const finalIndexes = await collection.indexes()
  const final = findAndVerifyIndexes(finalIndexes)
  if (!final.cycleIndex || final.legacyIndex) {
    throw new AssignmentCycleMigrationError('Final index verification failed.')
  }

  return { assignmentCount: afterBackfill.length, backfilled, cycleIndexName: CYCLE_INDEX_NAME }
}
