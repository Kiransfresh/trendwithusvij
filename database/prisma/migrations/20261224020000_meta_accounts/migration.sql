-- AlterTable
ALTER TABLE `connected_accounts` ADD COLUMN `ownerId` VARCHAR(120) NULL;

-- CreateIndex
CREATE INDEX `connected_accounts_ownerId_idx` ON `connected_accounts`(`ownerId`);

-- Facebook now offers import from the owner's own Pages. A rule that an administrator has edited is left alone.
UPDATE `platforms` SET `mode` = 'OWNER_API', `notes` = 'Connect your own Facebook Page to import its videos.', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `code` = 'FACEBOOK' AND `mode` = 'BLOCKED' AND `notes` = 'Use Facebook\'s own "Download your information" export.';
UPDATE `platforms` SET `notes` = 'Connect your own professional account, linked to your Facebook Page, to import your media.', `updatedAt` = CURRENT_TIMESTAMP(3)
WHERE `code` = 'INSTAGRAM' AND `notes` = 'Connect your own professional account to import your media.';
