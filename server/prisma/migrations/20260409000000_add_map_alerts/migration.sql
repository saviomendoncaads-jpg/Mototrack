BEGIN TRY

BEGIN TRAN;

-- CreateTable (IF NOT EXISTS — idempotente caso db push já tenha criado)
IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'map_alerts')
BEGIN
  CREATE TABLE [dbo].[map_alerts] (
    [id]            NVARCHAR(1000) NOT NULL,
    [type]          NVARCHAR(1000) NOT NULL,
    [lat]           FLOAT(53)      NOT NULL,
    [lng]           FLOAT(53)      NOT NULL,
    [user_id]       NVARCHAR(1000) NOT NULL,
    [reporter_name] NVARCHAR(1000) NOT NULL,
    [expires_at]    DATETIME2      NOT NULL,
    [created_at]    DATETIME2      NOT NULL CONSTRAINT [map_alerts_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [map_alerts_pkey] PRIMARY KEY CLUSTERED ([id])
  );
END;

-- CreateIndex
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'idx_map_alerts_expires' AND object_id = OBJECT_ID('dbo.map_alerts'))
BEGIN
  CREATE NONCLUSTERED INDEX [idx_map_alerts_expires] ON [dbo].[map_alerts]([expires_at]);
END;

-- AddForeignKey
IF NOT EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'map_alerts_user_id_fkey')
BEGIN
  ALTER TABLE [dbo].[map_alerts]
    ADD CONSTRAINT [map_alerts_user_id_fkey]
    FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id])
    ON DELETE CASCADE ON UPDATE CASCADE;
END;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
