import { PrismaClient } from '@prisma/client'

const db = new PrismaClient({ datasources: { db: { url: process.env.AZURE_DATABASE_URL } } })

async function run() {
  console.log('🗑️  Limpando tabelas no Azure SQL (ordem inversa de FK)...')

  await db.routePoint.deleteMany()
  await db.maintenance.deleteMany()
  await db.geofence.deleteMany()
  await db.circleMember.deleteMany()
  await db.pushToken.deleteMany()
  await db.mapAlert.deleteMany()
  await db.locationHistory.deleteMany()
  await db.circle.deleteMany()
  await db.route.deleteMany()
  await db.motorcycle.deleteMany()
  await db.refreshToken.deleteMany()
  await db.user.deleteMany()
  await db.tollBooth.deleteMany()

  console.log('✅  Banco limpo.')
  await db.$disconnect()
}

run().catch(e => { console.error('❌', e.message); process.exit(1) })
