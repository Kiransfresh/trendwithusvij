-- AlterTable
ALTER TABLE `media_items` ADD COLUMN `access` VARCHAR(10) NULL,
    ADD COLUMN `author` VARCHAR(191) NULL;

-- Public posts of X and LinkedIn may now be shown in their official players. Files stay locked in code.
UPDATE `platforms` SET `mode` = 'METADATA_ONLY' WHERE `code` IN ('X', 'LINKEDIN') AND `mode` = 'BLOCKED';
