import 'dotenv/config'
import { createServer } from 'http'
import { app } from './app'
import { registerLocationGateway } from './gateway/location.gateway'
import { createSocketServer } from './lib/socket'

const port = Number(process.env.PORT) || 3333

const httpServer = createServer(app)
const io = createSocketServer(httpServer)
registerLocationGateway(io)

httpServer.listen(port, () => {
  console.log(`HTTP + WS server running on http://localhost:${port}`)
})
