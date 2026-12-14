import mongoose from 'mongoose'

export async function mongoTransactionsAvailable() {
  const connection = mongoose.connection
  if (connection.readyState !== 1 || !connection.db) return false

  let probeSession
  try {
    const topology = await connection.db.admin().command({ hello: 1 })
    if (!topology.setName && topology.msg !== 'isdbgrid') return false

    probeSession = await mongoose.startSession()
    await probeSession.withTransaction(async () => {
      await connection.db.collection('role_definitions').findOne(
        { _id: new mongoose.Types.ObjectId('000000000000000000000000') },
        { session: probeSession },
      )
    })
    return true
  } catch {
    return false
  } finally {
    await probeSession?.endSession()
  }
}

export async function withAdminTransaction(operation) {
  if (!await mongoTransactionsAvailable()) {
    const error = new Error('MongoDB transactions are required for role administration.')
    error.code = 'ADMIN_TRANSACTIONS_UNAVAILABLE'
    throw error
  }

  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      result = await operation(session)
    })
    return result
  } finally {
    await session.endSession()
  }
}
