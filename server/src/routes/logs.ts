/**
 * Endpoint de logs remoto para sessões de teste.
 *
 * POST /logs  — recebe uma entrada de log do app mobile (fire-and-forget)
 * GET  /logs?secret=mototrack-logs — exibe os últimos logs armazenados em memória
 *
 * Sem banco de dados: buffer circular em RAM. Reiniciar o servidor limpa os logs.
 */

import { Router, Request, Response } from 'express'

export const logsRouter = Router()

// ─── Buffer em memória ────────────────────────────────────────────────────────

const MAX_ENTRIES = 200

interface LogEntry {
  level:      string
  message:    string
  data?:      unknown
  timestamp:  string
  platform:   string
  appVersion: string
  receivedAt: string
}

const store: LogEntry[] = []

function push(entry: Omit<LogEntry, 'receivedAt'>) {
  store.push({ ...entry, receivedAt: new Date().toISOString() })
  if (store.length > MAX_ENTRIES) store.shift()
}

// ─── POST /logs — recebe log do app ──────────────────────────────────────────

logsRouter.post('/', (req: Request, res: Response) => {
  try {
    const { level, message, data, timestamp, platform, appVersion } = req.body
    if (typeof message !== 'string') { res.sendStatus(400); return }

    push({ level: level ?? 'info', message, data, timestamp, platform, appVersion })

    // Log no console do servidor para depuração em tempo real
    const prefix = level === 'error' ? '🔴' : level === 'warn' ? '🟡' : '⚪'
    console.log(`${prefix} [app:${platform ?? '?'}] ${message}`, data ?? '')

    res.sendStatus(204)
  } catch {
    res.sendStatus(204) // nunca deixa o logger do cliente retentar
  }
})

// ─── GET /logs — visualiza logs (protegido por secret) ───────────────────────

const LOG_SECRET = process.env.LOG_SECRET ?? 'mototrack-logs'

logsRouter.get('/', (req: Request, res: Response) => {
  if (req.query.secret !== LOG_SECRET) {
    res.status(401).json({ message: 'Unauthorized' })
    return
  }

  const level = req.query.level as string | undefined
  const filtered = level ? store.filter((e) => e.level === level) : store

  res.json({
    total:   store.length,
    showing: filtered.length,
    logs:    [...filtered].reverse(), // mais recente primeiro
  })
})
