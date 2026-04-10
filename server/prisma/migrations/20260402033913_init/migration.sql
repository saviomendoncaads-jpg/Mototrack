BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[users] (
    [id] NVARCHAR(1000) NOT NULL,
    [name] NVARCHAR(1000) NOT NULL,
    [email] NVARCHAR(1000) NOT NULL,
    [phone] NVARCHAR(1000),
    [password] NVARCHAR(1000) NOT NULL,
    [avatar_url] NVARCHAR(1000),
    [vehicle_type] NVARCHAR(1000) NOT NULL CONSTRAINT [users_vehicle_type_df] DEFAULT 'MOTORCYCLE',
    [plate] NVARCHAR(1000),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [users_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [users_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [users_email_key] UNIQUE NONCLUSTERED ([email])
);

-- CreateTable
CREATE TABLE [dbo].[refresh_tokens] (
    [id] NVARCHAR(1000) NOT NULL,
    [token] NVARCHAR(1000) NOT NULL,
    [user_id] NVARCHAR(1000) NOT NULL,
    [expires_at] DATETIME2 NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [refresh_tokens_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [refresh_tokens_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [refresh_tokens_token_key] UNIQUE NONCLUSTERED ([token])
);

-- CreateTable
CREATE TABLE [dbo].[motorcycles] (
    [id] NVARCHAR(1000) NOT NULL,
    [brand] NVARCHAR(1000) NOT NULL,
    [model] NVARCHAR(1000) NOT NULL,
    [year] INT NOT NULL,
    [plate] NVARCHAR(1000) NOT NULL,
    [user_id] NVARCHAR(1000) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [motorcycles_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [motorcycles_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [motorcycles_plate_key] UNIQUE NONCLUSTERED ([plate])
);

-- CreateTable
CREATE TABLE [dbo].[maintenances] (
    [id] NVARCHAR(1000) NOT NULL,
    [motorcycle_id] NVARCHAR(1000) NOT NULL,
    [description] NVARCHAR(1000) NOT NULL,
    [mileage] INT NOT NULL,
    [cost] FLOAT(53),
    [date] DATETIME2 NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [maintenances_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    [updated_at] DATETIME2 NOT NULL,
    CONSTRAINT [maintenances_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[routes] (
    [id] NVARCHAR(1000) NOT NULL,
    [user_id] NVARCHAR(1000) NOT NULL,
    [started_at] DATETIME2 NOT NULL,
    [ended_at] DATETIME2,
    [distance_km] FLOAT(53),
    [created_at] DATETIME2 NOT NULL CONSTRAINT [routes_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [routes_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[route_points] (
    [id] NVARCHAR(1000) NOT NULL,
    [route_id] NVARCHAR(1000) NOT NULL,
    [lat] FLOAT(53) NOT NULL,
    [lng] FLOAT(53) NOT NULL,
    [heading] FLOAT(53),
    [speed] FLOAT(53),
    [altitude] FLOAT(53),
    [timestamp] DATETIME2 NOT NULL,
    CONSTRAINT [route_points_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [route_points_route_id_timestamp_idx] ON [dbo].[route_points]([route_id], [timestamp]);

-- AddForeignKey
ALTER TABLE [dbo].[refresh_tokens] ADD CONSTRAINT [refresh_tokens_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[motorcycles] ADD CONSTRAINT [motorcycles_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[maintenances] ADD CONSTRAINT [maintenances_motorcycle_id_fkey] FOREIGN KEY ([motorcycle_id]) REFERENCES [dbo].[motorcycles]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[routes] ADD CONSTRAINT [routes_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[route_points] ADD CONSTRAINT [route_points_route_id_fkey] FOREIGN KEY ([route_id]) REFERENCES [dbo].[routes]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
