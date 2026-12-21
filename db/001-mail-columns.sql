-- Columns the mail feature needs on Followup_console. Safe to run again.
ALTER TABLE Followup_console ADD COLUMN IF NOT EXISTS Subject VARCHAR(255) NULL;
ALTER TABLE Followup_console ADD COLUMN IF NOT EXISTS Follow_Up_Template VARCHAR(50) NULL;
ALTER TABLE Followup_console ADD COLUMN IF NOT EXISTS Payment_Link_Included TINYINT(1) NOT NULL DEFAULT 0;
ALTER TABLE Followup_console ADD COLUMN IF NOT EXISTS Initial_Send_Mail_Body MEDIUMTEXT NULL;
ALTER TABLE Followup_console ADD COLUMN IF NOT EXISTS Follow_Up_Mail_Body MEDIUMTEXT NULL;
ALTER TABLE Followup_console ADD COLUMN IF NOT EXISTS Recipient_Name VARCHAR(255) NULL;
