import mongoose from 'mongoose'

export async function connectDatabase(uri) {
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
}

export function isDatabaseConnected() {
  return mongoose.connection.readyState === 1
}

export async function disconnectDatabase() {
  await mongoose.disconnect()
}
