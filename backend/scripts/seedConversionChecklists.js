process.env.DOTENV_CONFIG_QUIET = 'true'

const [{ config }, { connectDatabase, disconnectDatabase }, { default: ConversionChecklistTemplate }, { default: ConversionOjtAssignment }, { default: ConversionOjtSubmission }, { conversionChecklistTemplates }, { mockIdentityFixtures }] = await Promise.all([
  import('../src/config/env.js'),
  import('../src/config/database.js'),
  import('../src/models/ConversionChecklistTemplate.js'),
  import('../src/models/ConversionOjtAssignment.js'),
  import('../src/models/ConversionOjtSubmission.js'),
  import('../src/data/conversionChecklistTemplates.js'),
  import('../src/dev/roleCatalog.js'),
])

let connected = false

try {
  let databaseHost
  try {
    databaseHost = new URL(config.mongodbUri).hostname
  } catch {
    throw new Error('Local development MongoDB must be configured before seeding.')
  }
  if (config.nodeEnv !== 'development' || !['127.0.0.1', 'localhost', '[::1]', '::1'].includes(databaseHost)) {
    throw new Error('Checklist seeding is restricted to a local development MongoDB database.')
  }

  await connectDatabase(config.mongodbUri)
  connected = true
  await ConversionChecklistTemplate.createIndexes()
  await ConversionOjtAssignment.createIndexes()
  await ConversionOjtSubmission.createIndexes()
  await ConversionChecklistTemplate.bulkWrite(conversionChecklistTemplates.map((template) => ({
    updateOne: {
      filter: { code: template.code },
      update: { $set: template },
      upsert: true,
    },
  })))

  const templates = await ConversionChecklistTemplate.find({
    code: { $in: conversionChecklistTemplates.map(({ code }) => code) },
  }).select('_id designation').lean()
  const templateIdByDesignation = new Map(templates.map((template) => [template.designation, template._id]))
  const demoAssignments = Object.values(mockIdentityFixtures)
    .filter((identity) => ['associate', 'floor-manager'].includes(identity.roleCode))
    .map((identity) => ({
      updateOne: {
        filter: { employeeKey: identity.employeeKey },
        update: { $setOnInsert: {
          employeeKey: identity.employeeKey,
          designation: identity.roleCode === 'associate' ? 'associate' : 'floor_manager',
          checklistTemplateId: templateIdByDesignation.get(identity.roleCode === 'associate' ? 'associate' : 'floor_manager'),
          status: 'assigned',
          draftResponses: [],
          assignedByEmployeeKey: 'SYSTEM:development-demo-seed',
          reviewerEmployeeKey: null,
        } },
        upsert: true,
      },
    }))
  await ConversionOjtAssignment.bulkWrite(demoAssignments)
  console.log(`Conversion OJT collections initialized: 3; checklist templates seeded: ${conversionChecklistTemplates.length}; synthetic demo assignments initialized: ${demoAssignments.length}`)
} catch {
  console.error('Checklist seeding failed. Verify local development MongoDB configuration and availability.')
  process.exitCode = 1
} finally {
  if (connected) {
    try {
      await disconnectDatabase()
    } catch {
      console.error('MongoDB disconnect failed after checklist seeding.')
      process.exitCode = 1
    }
  }
}
