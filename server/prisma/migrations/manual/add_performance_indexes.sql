-- ============================================================================
-- MotoTrack — Performance Indexes Migration
-- Apply with: sqlcmd -S <server> -d <database> -i add_performance_indexes.sql
-- Or via Prisma: npx prisma migrate dev --name add_performance_indexes
-- ============================================================================

-- ── 1. refresh_tokens — (userId, expiresAt) ──────────────────────────────────
-- Query: deleteMany({ where: { token, userId } }) on logout
-- Query: future cleanup of expired tokens per user
-- Non-clustered: high write frequency (created on every login)
CREATE NONCLUSTERED INDEX [idx_refresh_tokens_user_expires]
  ON [dbo].[refresh_tokens] ([user_id] ASC, [expires_at] ASC);

-- ── 2. motorcycles — (userId, createdAt DESC) ────────────────────────────────
-- Query: findMany({ where: { userId }, orderBy: { createdAt: 'desc' } })
-- Seek on user_id, pre-sorted by created_at — eliminates ORDER BY scan
CREATE NONCLUSTERED INDEX [idx_motorcycles_user_created]
  ON [dbo].[motorcycles] ([user_id] ASC, [created_at] DESC);

-- ── 3. maintenances — (motorcycleId, date DESC) ──────────────────────────────
-- Query: findMany({ where: { motorcycleId }, orderBy: { date: 'desc' } })
-- Also used by eager-load in GET /motorcycles/:id (include: { maintenances })
-- Composite covers filter + sort in a single index scan — no key lookup needed
CREATE NONCLUSTERED INDEX [idx_maintenances_moto_date]
  ON [dbo].[maintenances] ([motorcycle_id] ASC, [date] DESC);

-- ── 4. routes — (userId, startedAt DESC) ─────────────────────────────────────
-- Query: findMany({ where: { userId, endedAt: { not: null } }, orderBy: { startedAt: 'desc' } })
-- userId seek narrows the set; startedAt DESC is the sort direction used by the list endpoint
-- Hottest table during active navigation — NONCLUSTERED keeps INSERT cost low
CREATE NONCLUSTERED INDEX [idx_routes_user_started]
  ON [dbo].[routes] ([user_id] ASC, [started_at] DESC);

-- ── 5. circles — (ownerId) ───────────────────────────────────────────────────
-- Query: findMany({ where: { ownerId } }) in GET /circles and getUserCircleIds()
-- Called on every WebSocket connection (to join circle rooms)
CREATE NONCLUSTERED INDEX [idx_circles_owner]
  ON [dbo].[circles] ([owner_id] ASC);

-- ── 6. circle_members — (userId) ────────────────────────────────────────────
-- Query: findMany({ where: { userId } }) in getUserCircleIds() and GET /circles
-- The existing UNIQUE (circle_id, userId) does NOT serve userId-leading seeks
-- efficiently in SQL Server — a dedicated index is required
CREATE NONCLUSTERED INDEX [idx_circle_members_user]
  ON [dbo].[circle_members] ([user_id] ASC);

-- ── 7. geofences — (circleId) ────────────────────────────────────────────────
-- Query: findMany({ where: { circleId: { in: [...] } } }) in getCircleGeofences()
-- Called on EVERY location:update socket event for users in circles
-- This is the highest-frequency DB read in the entire system
CREATE NONCLUSTERED INDEX [idx_geofences_circle]
  ON [dbo].[geofences] ([circle_id] ASC);

-- ── 8. push_tokens — (userId) ────────────────────────────────────────────────
-- Query: findMany({ where: { userId } }) in sendPushToCircleMembers()
-- Called on geofence enter/exit events; the UNIQUE index on token alone
-- does not serve userId-only lookups
CREATE NONCLUSTERED INDEX [idx_push_tokens_user]
  ON [dbo].[push_tokens] ([user_id] ASC);

-- ── Already indexed — no changes needed ──────────────────────────────────────
-- users.email                           UNIQUE (login / register)
-- users.id                              PK / CLUSTERED
-- refresh_tokens.token                  UNIQUE (findUnique on auth/refresh)
-- route_points.[routeId, timestamp]     @@index (route replay, bulk insert)
-- location_history.[userId, timestamp]  @@index (member history query)
-- circles.inviteCode                    UNIQUE (POST /circles/join)
-- circle_members.[circleId, userId]     UNIQUE (membership check)
-- push_tokens.token                     UNIQUE (upsert)
-- motorcycles.plate                     UNIQUE
