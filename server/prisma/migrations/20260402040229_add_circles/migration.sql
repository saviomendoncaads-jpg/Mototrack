BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[circles] (
    [id] NVARCHAR(1000) NOT NULL,
    [name] NVARCHAR(1000) NOT NULL,
    [invite_code] NVARCHAR(6) NOT NULL,
    [owner_id] NVARCHAR(1000) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [circles_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [circles_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [circles_invite_code_key] UNIQUE NONCLUSTERED ([invite_code])
);

-- CreateTable
CREATE TABLE [dbo].[circle_members] (
    [id] NVARCHAR(1000) NOT NULL,
    [circle_id] NVARCHAR(1000) NOT NULL,
    [user_id] NVARCHAR(1000) NOT NULL,
    [joined_at] DATETIME2 NOT NULL CONSTRAINT [circle_members_joined_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [circle_members_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [circle_members_circle_id_user_id_key] UNIQUE NONCLUSTERED ([circle_id],[user_id])
);

-- CreateTable
CREATE TABLE [dbo].[location_history] (
    [id] NVARCHAR(1000) NOT NULL,
    [user_id] NVARCHAR(1000) NOT NULL,
    [lat] FLOAT(53) NOT NULL,
    [lng] FLOAT(53) NOT NULL,
    [heading] FLOAT(53),
    [speed] FLOAT(53),
    [timestamp] DATETIME2 NOT NULL CONSTRAINT [location_history_timestamp_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [location_history_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[geofences] (
    [id] NVARCHAR(1000) NOT NULL,
    [circle_id] NVARCHAR(1000) NOT NULL,
    [name] NVARCHAR(1000) NOT NULL,
    [lat] FLOAT(53) NOT NULL,
    [lng] FLOAT(53) NOT NULL,
    [radius_m] FLOAT(53) NOT NULL,
    [created_by_id] NVARCHAR(1000) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [geofences_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [geofences_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[push_tokens] (
    [id] NVARCHAR(1000) NOT NULL,
    [user_id] NVARCHAR(1000) NOT NULL,
    [token] NVARCHAR(1000) NOT NULL,
    [created_at] DATETIME2 NOT NULL CONSTRAINT [push_tokens_created_at_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [push_tokens_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [push_tokens_token_key] UNIQUE NONCLUSTERED ([token])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [location_history_user_id_timestamp_idx] ON [dbo].[location_history]([user_id], [timestamp]);

-- AddForeignKey
ALTER TABLE [dbo].[circles] ADD CONSTRAINT [circles_owner_id_fkey] FOREIGN KEY ([owner_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[circle_members] ADD CONSTRAINT [circle_members_circle_id_fkey] FOREIGN KEY ([circle_id]) REFERENCES [dbo].[circles]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[circle_members] ADD CONSTRAINT [circle_members_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[location_history] ADD CONSTRAINT [location_history_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[geofences] ADD CONSTRAINT [geofences_circle_id_fkey] FOREIGN KEY ([circle_id]) REFERENCES [dbo].[circles]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[geofences] ADD CONSTRAINT [geofences_created_by_id_fkey] FOREIGN KEY ([created_by_id]) REFERENCES [dbo].[users]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[push_tokens] ADD CONSTRAINT [push_tokens_user_id_fkey] FOREIGN KEY ([user_id]) REFERENCES [dbo].[users]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
