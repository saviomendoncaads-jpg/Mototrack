/**
 * Migração de dados: SQL Server local → Azure SQL
 *
 * Uso:
 *   LOCAL_DATABASE_URL="..." AZURE_DATABASE_URL="..." npx tsx scripts/migrate-to-azure.ts
 */

import { PrismaClient } from '@prisma/client'

// LOCAL_DATABASE_URL vem do .env (DATABASE_URL padrão) ou de LOCAL_DATABASE_URL explícita
const LOCAL_URL  = process.env.LOCAL_DATABASE_URL ?? process.env.DATABASE_URL
const AZURE_URL  = process.env.AZURE_DATABASE_URL

if (!LOCAL_URL || !AZURE_URL) {
  console.error('❌  Defina AZURE_DATABASE_URL antes de rodar (LOCAL_DATABASE_URL é opcional — usa DATABASE_URL do .env).')
  process.exit(1)
}

const local = new PrismaClient({ datasources: { db: { url: LOCAL_URL } } })
const azure = new PrismaClient({ datasources: { db: { url: AZURE_URL } } })

async function migrate() {
  console.log('🔌  Conectando aos bancos...')
  await local.$connect()
  await azure.$connect()

  // ── 1. Tabelas sem dependências ─────────────────────────────────────────────

  await migrateTable('TollBooth', () => local.tollBooth.findMany(), (rows) =>
    azure.tollBooth.createMany({ data: rows })
  )

  await migrateTable('User', () => local.user.findMany(), (rows) =>
    azure.user.createMany({ data: rows })
  )

  // ── 2. Tabelas que dependem de User ─────────────────────────────────────────

  await migrateTable('RefreshToken', () => local.refreshToken.findMany(), (rows) =>
    azure.refreshToken.createMany({ data: rows })
  )

  await migrateTable('Motorcycle', () => local.motorcycle.findMany(), (rows) =>
    azure.motorcycle.createMany({ data: rows })
  )

  await migrateTable('Route', () => local.route.findMany(), (rows) =>
    azure.route.createMany({ data: rows })
  )

  await migrateTable('Circle', () => local.circle.findMany(), (rows) =>
    azure.circle.createMany({ data: rows })
  )

  await migrateTable('LocationHistory', () => local.locationHistory.findMany(), (rows) =>
    azure.locationHistory.createMany({ data: rows })
  )

  await migrateTable('MapAlert', () => local.mapAlert.findMany(), (rows) =>
    azure.mapAlert.createMany({ data: rows })
  )

  await migrateTable('PushToken', () => local.pushToken.findMany(), (rows) =>
    azure.pushToken.createMany({ data: rows })
  )

  // ── 3. Tabelas que dependem de Circle + User ────────────────────────────────

  await migrateTable('CircleMember', () => local.circleMember.findMany(), (rows) =>
    azure.circleMember.createMany({ data: rows })
  )

  await migrateTable('Geofence', () => local.geofence.findMany(), (rows) =>
    azure.geofence.createMany({ data: rows })
  )

  // ── 4. Tabelas que dependem de Motorcycle / Route ───────────────────────────

  await migrateTable('Maintenance', () => local.maintenance.findMany(), (rows) =>
    azure.maintenance.createMany({ data: rows })
  )

  await migrateTable('RoutePoint', () => local.routePoint.findMany(), (rows) =>
    azure.routePoint.createMany({ data: rows })
  )

  console.log('\n✅  Migração concluída!')
}

async function migrateTable<T>(
  name: string,
  read: () => Promise<T[]>,
  write: (rows: T[]) => Promise<{ count: number }>
) {
  process.stdout.write(`  → ${name.padEnd(20)}`)
  const rows = await read()

  if (rows.length === 0) {
    console.log('0 registros, pulando.')
    return
  }

  // Migra em lotes de 500 para evitar timeout
  // Azure SQL não suporta skipDuplicates — passa os dados direto
  const BATCH = 500
  let total = 0
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH)
    const result = await write(batch)
    total += result.count
  }

  console.log(`${total} / ${rows.length} registros migrados`)
}

migrate()
  .catch((err) => {
    console.error('\n❌  Erro durante a migração:', err.message)
    process.exit(1)
  })
  .finally(async () => {
    await local.$disconnect()
    await azure.$disconnect()
  })
