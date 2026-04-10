BEGIN TRY
BEGIN TRAN;

-- 1. Add device_id column (nullable)
IF NOT EXISTS (
  SELECT 1 FROM sys.columns
  WHERE object_id = OBJECT_ID(N'[dbo].[users]') AND name = N'device_id'
)
  EXEC sp_executesql N'ALTER TABLE [dbo].[users] ADD [device_id] NVARCHAR(1000)';

-- 2. Remove non-filtered unique constraint if the failed db push left one behind
IF EXISTS (
  SELECT 1 FROM sys.key_constraints
  WHERE name = N'users_device_id_key' AND parent_object_id = OBJECT_ID(N'[dbo].[users]')
)
  EXEC sp_executesql N'ALTER TABLE [dbo].[users] DROP CONSTRAINT [users_device_id_key]';

-- 3. Create filtered unique index (allows multiple NULLs — no data conflict)
IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'users_device_id_key' AND object_id = OBJECT_ID(N'[dbo].[users]')
)
  EXEC sp_executesql N'
    CREATE UNIQUE NONCLUSTERED INDEX [users_device_id_key]
    ON [dbo].[users] ([device_id])
    WHERE [device_id] IS NOT NULL
  ';

-- 4. Drop email unique constraint to allow ALTER COLUMN
IF EXISTS (
  SELECT 1 FROM sys.key_constraints
  WHERE name = N'users_email_key' AND parent_object_id = OBJECT_ID(N'[dbo].[users]')
)
  ALTER TABLE [dbo].[users] DROP CONSTRAINT [users_email_key];

IF EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'users_email_key' AND object_id = OBJECT_ID(N'[dbo].[users]')
)
  DROP INDEX [users_email_key] ON [dbo].[users];

-- 5. Make email nullable
ALTER TABLE [dbo].[users] ALTER COLUMN [email] NVARCHAR(1000);

-- 6. Re-add filtered unique index on email
IF NOT EXISTS (
  SELECT 1 FROM sys.indexes
  WHERE name = N'users_email_key' AND object_id = OBJECT_ID(N'[dbo].[users]')
)
  CREATE UNIQUE NONCLUSTERED INDEX [users_email_key]
    ON [dbo].[users] ([email])
    WHERE [email] IS NOT NULL;

-- 7. Make password nullable
ALTER TABLE [dbo].[users] ALTER COLUMN [password] NVARCHAR(1000);

COMMIT TRAN;
END TRY
BEGIN CATCH
  IF @@TRANCOUNT > 0 ROLLBACK TRAN;
  THROW;
END CATCH
