import { PrismaClient } from '@prisma/client'

const db = new PrismaClient({ datasources: { db: { url: process.env.AZURE_DATABASE_URL } } })

async function run() {
  const cols: any[] = await db.$queryRawUnsafe(
    "SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='users'"
  )
  const existing = cols.map((c: any) => c.COLUMN_NAME)
  console.log('Colunas existentes:', existing.join(', '))

  const toAdd: string[] = []
  if (!existing.includes('home_lat'))    toAdd.push('[home_lat] FLOAT(53) NULL')
  if (!existing.includes('home_lng'))    toAdd.push('[home_lng] FLOAT(53) NULL')
  if (!existing.includes('plate'))       toAdd.push('[plate] NVARCHAR(1000) NULL')
  if (!existing.includes('vehicle_type')) toAdd.push("[vehicle_type] NVARCHAR(1000) NOT NULL DEFAULT 'MOTORCYCLE'")

  if (toAdd.length === 0) {
    console.log('✅  Nenhuma coluna faltando.')
  } else {
    console.log('Adicionando:', toAdd.join(', '))
    await db.$executeRawUnsafe(`ALTER TABLE [dbo].[users] ADD ${toAdd.join(', ')}`)
    console.log('✅  Colunas adicionadas.')
  }

  await db.$disconnect()
}

run().catch(e => { console.error('❌', e.message); process.exit(1) })
