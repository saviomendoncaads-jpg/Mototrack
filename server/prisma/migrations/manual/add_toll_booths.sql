-- ============================================================================
-- MotoTrack — Toll Booths Table
-- Apply: npx prisma migrate dev --name add_toll_booths
-- ============================================================================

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

-- ── Seed inicial — valores PE (Abril/2026) ──────────────────────────────────
INSERT INTO [dbo].[toll_booths]
  ([slug], [name], [highway], [concessionaire], [state],
   [lat], [lng], [price_car], [price_moto],
   [price_car_weekend], [price_moto_weekend], [source_url])
VALUES
  ('rota-do-atlantico-pe',
   'Rota do Atlântico', 'PE-060', 'Rota do Atlântico S.A.', 'PE',
   -8.7588, -35.1038, 11.60, 5.80, NULL, NULL,
   'https://www.rotadoatlantico.com.br/tarifas.php'),

  ('rota-dos-coqueiros-pe',
   'Rota dos Coqueiros', 'PE-049', 'Rota dos Coqueiros S.A.', 'PE',
   -7.8337, -34.9143, 9.80, 4.90, 14.70, 7.35,
   'https://www.rotadoscoqueiros.com.br/tarifas.php');
