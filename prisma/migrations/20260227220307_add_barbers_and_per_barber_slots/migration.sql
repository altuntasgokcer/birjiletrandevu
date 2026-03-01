-- CreateTable
CREATE TABLE "Barber" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "workStart" INTEGER NOT NULL,
    "workEnd" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Appointment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "customerId" TEXT NOT NULL,
    "barberId" TEXT,
    "barberName" TEXT,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'booked',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "remindedAt" DATETIME,
    CONSTRAINT "Appointment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "User" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Appointment_barberId_fkey" FOREIGN KEY ("barberId") REFERENCES "Barber" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Appointment" ("createdAt", "customerId", "customerName", "customerPhone", "date", "id", "note", "remindedAt", "status", "time") SELECT "createdAt", "customerId", "customerName", "customerPhone", "date", "id", "note", "remindedAt", "status", "time" FROM "Appointment";
DROP TABLE "Appointment";
ALTER TABLE "new_Appointment" RENAME TO "Appointment";
CREATE INDEX "Appointment_date_time_idx" ON "Appointment"("date", "time");
CREATE INDEX "Appointment_barberId_idx" ON "Appointment"("barberId");
CREATE INDEX "Appointment_customerId_idx" ON "Appointment"("customerId");
CREATE TABLE "new_BlockedSlot" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "date" TEXT NOT NULL,
    "time" TEXT NOT NULL,
    "barberId" TEXT,
    CONSTRAINT "BlockedSlot_barberId_fkey" FOREIGN KEY ("barberId") REFERENCES "Barber" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_BlockedSlot" ("date", "id", "time") SELECT "date", "id", "time" FROM "BlockedSlot";
DROP TABLE "BlockedSlot";
ALTER TABLE "new_BlockedSlot" RENAME TO "BlockedSlot";
CREATE INDEX "BlockedSlot_date_time_idx" ON "BlockedSlot"("date", "time");
CREATE INDEX "BlockedSlot_barberId_idx" ON "BlockedSlot"("barberId");
CREATE INDEX "BlockedSlot_date_time_barberId_idx" ON "BlockedSlot"("date", "time", "barberId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "Barber_name_key" ON "Barber"("name");
