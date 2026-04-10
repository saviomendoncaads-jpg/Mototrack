/**
 * Logger remoto leve para sessões de teste.
 *
 * - Captura console.error / console.warn e erros JS não tratados (ErrorUtils).
 * - Mantém os últimos MAX_ENTRIES logs em memória.
 * - Envia cada entrada ao backend via POST /logs (fire-and-forget).
 *
 * Inicialização: chame initLogger() uma vez em app/_layout.tsx.
 * Visualização:  GET http://<API_URL>/logs?secret=mototrack-logs  (somente no servidor)
 */

import { Platform } from 'react-native'

// ─── Tipos ───────────────────────────────────────────────────────────────────

type LogLevel = 'error' | 'warn' | 'info'

interface LogEntry {
  level:     LogLevel
  message:   string
  data?:     unknown
  timestamp: string
  platform:  string
  appVersion: string
}

// ─── Buffer em memória ───────────────────────────────────────────────────────

const MAX_ENTRIES = 60
const buffer: LogEntry[] = []

// Importação lazy do api para não criar dependência circular na inicialização
let _postLog: ((entry: LogEntry) => void) | null = null

function setPostLog(fn: (entry: LogEntry) => void) {
  _postLog = fn
}

function record(level: LogLevel, message: string, data?: unknown) {
  const entry: LogEntry = {
    level,
    message,
    data,
    timestamp:  new Date().toISOString(),
    platform:   Platform.OS,
    appVersion: '1.0.0',
  }

  buffer.push(entry)
  if (buffer.length > MAX_ENTRIES) buffer.shift()

  _postLog?.(entry)
}

// ─── API pública ─────────────────────────────────────────────────────────────

export const logger = {
  error(message: string, data?: unknown) {
    console.error('[MT]', message, data ?? '')
    record('error', message, data)
  },
  warn(message: string, data?: unknown) {
    console.warn('[MT]', message, data ?? '')
    record('warn', message, data)
  },
  info(message: string, data?: unknown) {
    console.log('[MT]', message, data ?? '')
    record('info', message, data)
  },
  /** Retorna cópia do buffer local para debugging in-app */
  dump(): LogEntry[] {
    return [...buffer]
  },
}

// ─── Inicialização global ─────────────────────────────────────────────────────

export function initLogger() {
  // Importação dinâmica para evitar dependência circular (api → authStore → SecureStore)
  import('../services/api').then(({ api }) => {
    setPostLog((entry) => {
      api.post('/logs', entry).catch(() => { /* silencia falhas de rede no logger */ })
    })
  })

  // Captura erros JS não tratados (crashes)
  const prevHandler = ErrorUtils.getGlobalHandler()
  ErrorUtils.setGlobalHandler((error: Error, isFatal?: boolean) => {
    record('error', isFatal ? '[FATAL] ' + error.message : '[UNHANDLED] ' + error.message, {
      stack: error.stack,
      isFatal,
    })
    prevHandler?.(error, isFatal)
  })
}
