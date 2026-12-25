-- AlterTable
ALTER TABLE `download_batches` ADD COLUMN `duplicateCount` INTEGER NOT NULL DEFAULT 0,
    MODIFY `status` ENUM('VALIDATING', 'READY', 'QUEUED', 'FINISHED') NOT NULL DEFAULT 'VALIDATING';

-- AlterTable
ALTER TABLE `download_files` MODIFY `kind` ENUM('VIDEO', 'IMAGE', 'AUDIO') NOT NULL;

-- AlterTable
ALTER TABLE `download_jobs` ADD COLUMN `hiddenAt` DATETIME(3) NULL,
    MODIFY `kind` ENUM('VIDEO', 'IMAGE', 'AUDIO') NOT NULL;

-- AlterTable
ALTER TABLE `media_items` ADD COLUMN `statusCode` VARCHAR(40) NULL,
    MODIFY `kind` ENUM('VIDEO', 'IMAGE', 'AUDIO') NULL;

-- AlterTable
ALTER TABLE `payments` ADD COLUMN `couponId` CHAR(36) NULL,
    ADD COLUMN `discountPaise` INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE `plans` ADD COLUMN `audioDailyLimit` INTEGER NULL;

-- AlterTable
ALTER TABLE `platforms` ADD COLUMN `dailyLimit` INTEGER NULL,
    ADD COLUMN `kinds` JSON NULL,
    ADD COLUMN `maxFileSizeMb` INTEGER NULL;

-- AlterTable
ALTER TABLE `usage_logs` MODIFY `kind` ENUM('VIDEO', 'IMAGE', 'AUDIO') NOT NULL;

-- CreateTable
CREATE TABLE `coupons` (
    `id` CHAR(36) NOT NULL,
    `code` VARCHAR(30) NOT NULL,
    `percentOff` INTEGER NOT NULL,
    `planCode` VARCHAR(40) NULL,
    `maxUses` INTEGER NULL,
    `perUser` INTEGER NOT NULL DEFAULT 1,
    `startsAt` DATETIME(3) NULL,
    `expiresAt` DATETIME(3) NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `coupons_code_key`(`code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `payments_couponId_status_idx` ON `payments`(`couponId`, `status`);

-- AddForeignKey
ALTER TABLE `payments` ADD CONSTRAINT `payments_couponId_fkey` FOREIGN KEY (`couponId`) REFERENCES `coupons`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;


-- Music files start with the same daily limit as images.
UPDATE `plans` SET `audioDailyLimit` = `imageDailyLimit`;

-- Imports whose downloads have all ended are no longer shown as running.
UPDATE `download_batches` b SET b.`status` = 'FINISHED'
WHERE b.`status` = 'QUEUED' AND NOT EXISTS (SELECT 1 FROM `download_jobs` j WHERE j.`batchId` = b.`id` AND j.`status` IN ('QUEUED', 'PROCESSING'));
