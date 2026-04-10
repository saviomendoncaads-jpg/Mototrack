-- Already applied manually. This file exists so Prisma recognises the migration as resolved.

CREATE NONCLUSTERED INDEX [idx_refresh_tokens_user_expires]
  ON [dbo].[refresh_tokens] ([user_id] ASC, [expires_at] ASC);

CREATE NONCLUSTERED INDEX [idx_motorcycles_user_created]
  ON [dbo].[motorcycles] ([user_id] ASC, [created_at] DESC);

CREATE NONCLUSTERED INDEX [idx_maintenances_moto_date]
  ON [dbo].[maintenances] ([motorcycle_id] ASC, [date] DESC);

CREATE NONCLUSTERED INDEX [idx_routes_user_started]
  ON [dbo].[routes] ([user_id] ASC, [started_at] DESC);

CREATE NONCLUSTERED INDEX [idx_circles_owner]
  ON [dbo].[circles] ([owner_id] ASC);

CREATE NONCLUSTERED INDEX [idx_circle_members_user]
  ON [dbo].[circle_members] ([user_id] ASC);

CREATE NONCLUSTERED INDEX [idx_geofences_circle]
  ON [dbo].[geofences] ([circle_id] ASC);

CREATE NONCLUSTERED INDEX [idx_push_tokens_user]
  ON [dbo].[push_tokens] ([user_id] ASC);

CREATE TABLE [dbo].[toll_booths] (
  [id]                   NVARCHAR(36)    NOT NULL DEFAULT NEWID(),
  [slug]                 NVARCHAR(100)   NOT NULL,
  [name]                 NVARCHAR(255)   NOT NULL,
  [highway]              NVARCHAR(255)   NULL,
  [concessionaire]       NVARCHAR(255)   NULL,
  [state]                NVARCHAR(2)     NOT NULL DEFAULT 'PE',
  [lat]                  FLOAT           NULL,
  [lng]                  FLOAT           NULL,
  [price_car]            FLOAT           NOT NULL,
  [price_moto]           FLOAT           NOT NULL,
  [price_car_weekend]    FLOAT           NULL,
  [price_moto_weekend]   FLOAT           NULL,
  [source_url]           NVARCHAR(500)   NULL,
  [last_updated]         DATETIME2       NOT NULL DEFAULT GETDATE(),
  [created_at]           DATETIME2       NOT NULL DEFAULT GETDATE(),

  CONSTRAINT [PK_toll_booths] PRIMARY KEY CLUSTERED ([id]),
  CONSTRAINT [UQ_toll_booths_slug] UNIQUE ([slug])
);

CREATE NONCLUSTERED INDEX [idx_toll_booths_state]
  ON [dbo].[toll_booths] ([state] ASC);
