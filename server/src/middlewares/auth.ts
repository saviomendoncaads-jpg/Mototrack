import { NextFunction, Request, Response } from 'express'
import { prisma } from '../lib/prisma'

declare global {
  namespace Express {
    interface Request {
      userId: string
    }
  }
}

export async function authenticate(req: Request, res: Response, next: NextFunction) {
  const deviceId = req.headers['x-device-id'] as string | undefined

  if (!deviceId || deviceId.trim() === '') {
    return res.status(401).json({ message: 'Missing device ID' })
  }

  try {
    let user = await prisma.user.findUnique({ where: { deviceId } })

    if (!user) {
      user = await prisma.user.create({
        data: {
          deviceId,
          name: `Rider ${deviceId.slice(0, 6)}`,
        },
      })
    }

    req.userId = user.id
    next()
  } catch (err) {
    next(err)
  }
}
