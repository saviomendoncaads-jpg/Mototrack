# MotoTrack — Convenções do Projeto

## Visão Geral

Aplicativo para gerenciamento de motocicletas e histórico de manutenções.

- **`/mobile`** — React Native com Expo (app mobile)
- **`/server`** — Node.js + Express + TypeScript (API REST)
- **`docker-compose.yml`** — PostgreSQL via Docker

---

## Backend (`/server`)

### Stack
- Node.js + Express + TypeScript
- Prisma ORM + PostgreSQL
- Zod para validação de entrada
- `bcryptjs` para hash de senhas
- `jsonwebtoken` para JWT (access 15min + refresh 7d)
- `socket.io` para WebSocket (geolocalização em tempo real)
- `tsx` para desenvolvimento com hot reload

### Estrutura
```
server/
  prisma/
    schema.prisma      # modelos do banco
    seed.ts            # dados iniciais
  src/
    lib/
      prisma.ts        # instância singleton do PrismaClient
    middlewares/
      error-handler.ts # captura ZodError e erros genéricos
    routes/
      users.ts
      motorcycles.ts
      maintenances.ts
    app.ts             # configura Express, rotas e middlewares
    index.ts           # entry point, sobe o servidor
```

### WebSocket (Socket.io)
- Porta compartilhada com HTTP (mesmo `httpServer`)
- Auth via `socket.handshake.auth.token` (JWT access token)
- Eventos: `location:update` (client→server), `location:nearby` (server→client), `route:start`, `route:end`
- Gateway em `src/gateway/location.gateway.ts`
- Store em memória (`src/services/location.service.ts`) — não persiste entre restarts
- Pontos de rota são bufferizados em memória e flushed no banco ao `route:end` / disconnect
- Haversine para cálculo de distância e busca de usuários próximos (raio padrão 50 km)

### Autenticação
- `POST /auth/register` — cria usuário, retorna `{ user, accessToken, refreshToken }`
- `POST /auth/login` — valida credenciais, retorna `{ user, accessToken, refreshToken }`
- `POST /auth/refresh` — rota de token rotation; troca refreshToken por novo par
- `POST /auth/logout` — requer Bearer token; invalida refreshToken do banco
- Rotas protegidas usam o middleware `authenticate` de `src/middlewares/auth.ts`
- Access token: 15 min · Refresh token: 7 dias, armazenado na tabela `refresh_tokens`

### Convenções
- Sempre use `async/await` com `try/catch` + `next(err)` nas rotas.
- Valide o body da requisição com Zod antes de qualquer lógica.
- Nunca exponha o campo `password` nas respostas; use `select` do Prisma.
- Nomes de tabelas em `snake_case` via `@@map` / `@map` no schema Prisma.
- IDs são `uuid` gerados pelo banco (`@default(uuid())`).
- Adicione novas rotas em arquivos separados dentro de `src/routes/` e registre em `app.ts`.

### Comandos
```bash
cd server
cp .env.example .env        # configure DATABASE_URL
npm install
npm run db:migrate          # cria/aplica migrations
npm run dev                 # servidor em modo watch
```

---

## Frontend Mobile (`/mobile`)

### Stack
- Expo SDK 51 + React Native
- Expo Router (file-based routing, grupos `(auth)` e `(app)`)
- NativeWind (Tailwind CSS para React Native)
- Zustand para estado global de auth (com persistência no SecureStore)
- Axios para chamadas à API (com interceptor de refresh automático)
- `react-hook-form` + Zod para validação de formulários
- `expo-location` + `expo-task-manager` para rastreamento foreground/background
- `react-native-maps` com Google Maps para exibição do mapa
- `socket.io-client` para comunicação em tempo real

### Estrutura
```
mobile/
  app/                       # rotas (Expo Router)
    _layout.tsx              # layout raiz + AuthGuard
    (auth)/
      _layout.tsx
      login.tsx              # tela de login
      register.tsx           # tela de cadastro
    (app)/
      _layout.tsx
      index.tsx              # home autenticada
    motorcycles/
      index.tsx
  src/
    components/
      FormField.tsx              # input de formulário reutilizável
    hooks/
      useAuth.ts                 # login / register / logout
      useSocket.ts               # singleton socket.io-client
      useLocation.ts             # expo-location foreground + background task
      useNearbyUsers.ts          # escuta location:nearby do socket
      useRouteRecording.ts       # route:start / route:end via socket
    services/
      api.ts                     # Axios + interceptor de refresh
    store/
      auth.store.ts              # Zustand + SecureStore
    types/
      index.ts                   # interfaces compartilhadas
```

### Convenções
- Toda tela fica em `app/`. Componentes reutilizáveis ficam em `src/components/`.
- Use NativeWind (`className`) para estilização. Evite `StyleSheet.create`.
- O estado global usa Zustand. Não use Context API para estado derivado de servidor.
- Variáveis de ambiente expostas ao cliente devem ter prefixo `EXPO_PUBLIC_`.
- A instância do Axios (`src/services/api.ts`) é a única forma de chamar a API.
- Formulários usam sempre `react-hook-form` + `zodResolver`. Nunca `useState` para campos individuais.
- O guard de autenticação fica em `app/_layout.tsx` (AuthGuard). Não replique lógica de redirect nas telas.
- Tokens são sempre lidos/escritos via `useAuthStore`. Nunca acesse o `SecureStore` diretamente nas telas.
- O socket é um singleton de módulo em `src/hooks/useSocket.ts`. Use `getSocket()` para emitir eventos fora de componentes (ex: background task). Use `useSocketConnection()` em componentes que precisam garantir a conexão.
- Background location task (`BG_LOCATION_TASK`) deve ser definida no nível de módulo, fora de qualquer componente ou hook, para ser registrada corretamente pelo TaskManager.
- Chaves da Google Maps API ficam em `app.json` (produção) e `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` no `.env` (referência). Nunca commite chaves reais.

### Comandos
```bash
cd mobile
cp .env.example .env
npm install
npm start               # abre o Expo Dev Server
```

---

## Banco de Dados

### Subir o PostgreSQL
```bash
docker compose up -d
```

### Migrations
```bash
cd server
npm run db:migrate      # desenvolvimento (gera e aplica migration)
npm run db:deploy       # produção (aplica migrations existentes)
npm run db:studio       # abre o Prisma Studio na porta 5555
```

---

## Fluxo de Desenvolvimento

1. Suba o banco: `docker compose up -d`
2. Configure `.env` em `/server`
3. Aplique migrations: `cd server && npm run db:migrate`
4. Suba a API: `npm run dev` (porta 3333)
5. Configure `.env` em `/mobile`
6. Suba o app: `cd mobile && npm start`

---

## Regras Gerais

- TypeScript strict em ambos os projetos — sem `any` implícito.
- Não commite arquivos `.env`.
- Toda rota nova no backend precisa de validação Zod.
- Toda tela nova no mobile deve usar `SafeAreaView` ou respeitar o `SafeAreaProvider` do layout raiz.
- Siga a nomenclatura existente: `camelCase` para variáveis/funções, `PascalCase` para tipos e componentes.
