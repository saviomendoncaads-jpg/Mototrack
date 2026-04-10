import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

async function main() {
  const user = await prisma.user.upsert({
    where: { email: 'test@mototrack.dev' },
    update: {},
    create: {
      name: 'Test User',
      email: 'test@mototrack.dev',
      password: 'hashed_password_here',
      motorcycles: {
        create: {
          brand: 'Honda',
          model: 'CB 500F',
          year: 2022,
          plate: 'ABC1D23',
        },
      },
    },
  })

  console.log({ user })
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect())
