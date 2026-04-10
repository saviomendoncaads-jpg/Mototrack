import cors from 'cors'
import express from 'express'
import helmet from 'helmet'
import { errorHandler } from './middlewares/error-handler'
import { authRouter } from './routes/auth'
import { alertsRouter } from './routes/alerts'
import { logsRouter } from './routes/logs'
import { circlesRouter } from './routes/circles'
import { maintenancesRouter } from './routes/maintenances'
import { motorcyclesRouter } from './routes/motorcycles'
import { routesRouter } from './routes/routes'
import { tollsRouter } from './routes/tolls'
import { usersRouter } from './routes/users'

export const app = express()

app.use(helmet())
app.use(cors())
app.use(express.json())

app.get('/health', (_req, res) => res.json({ status: 'ok' }))

app.use('/auth', authRouter)
app.use('/users', usersRouter)
app.use('/motorcycles', motorcyclesRouter)
app.use('/maintenances', maintenancesRouter)
app.use('/routes', routesRouter)
app.use('/circles', circlesRouter)
app.use('/tolls', tollsRouter)
app.use('/alerts', alertsRouter)
app.use('/logs', logsRouter)

app.use(errorHandler)
