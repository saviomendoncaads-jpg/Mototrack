import Expo, { ExpoPushMessage } from 'expo-server-sdk'
import { prisma } from '../lib/prisma'

const expo = new Expo()

export async function sendPushToUser(
  userId: string,
  title: string,
  body: string,
  data?: Record<string, unknown>,
): Promise<void> {
  const tokens = await prisma.pushToken.findMany({ where: { userId } })
  if (!tokens.length) return

  const messages: ExpoPushMessage[] = tokens
    .filter((t) => Expo.isExpoPushToken(t.token))
    .map((t) => ({
      to: t.token,
      sound: 'default' as const,
      title,
      body,
      data,
    }))

  if (!messages.length) return

  const chunks = expo.chunkPushNotifications(messages)
  for (const chunk of chunks) {
    try {
      await expo.sendPushNotificationsAsync(chunk)
    } catch (err) {
      console.error('[Push] send error:', err)
    }
  }
}

export async function sendPushToCircleMembers(
  circleId: string,
  excludeUserId: string,
  title: string,
  body: string,
  data?: Record<string, unknown>,
): Promise<void> {
  const members = await prisma.circleMember.findMany({
    where: { circleId, userId: { not: excludeUserId } },
    select: { userId: true },
  })

  await Promise.all(
    members.map((m) => sendPushToUser(m.userId, title, body, data)),
  )
}
