-- CreateTable
CREATE TABLE "UserSettings" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "destinationCountry" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserSettings_userId_key" ON "UserSettings"("userId");

-- AddForeignKey
ALTER TABLE "UserSettings" ADD CONSTRAINT "UserSettings_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AlterTable
ALTER TABLE "ImportJob" ADD COLUMN "destinationCountry" TEXT,
ADD COLUMN "checkedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "availableCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "unavailableCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "unverifiedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "skippedCount" INTEGER NOT NULL DEFAULT 0;
