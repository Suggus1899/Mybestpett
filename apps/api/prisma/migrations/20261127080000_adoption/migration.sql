
-- CreateEnum
CREATE TYPE "AdoptionStatus" AS ENUM ('PENDING', 'IN_REVIEW', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'COMPLETED');

-- CreateEnum
CREATE TYPE "HousingType" AS ENUM ('HOUSE', 'APARTMENT', 'FARM', 'OTHER');

-- CreateEnum
CREATE TYPE "FollowUpStatus" AS ENUM ('PENDING', 'DONE');

-- CreateEnum
CREATE TYPE "Wellbeing" AS ENUM ('GOOD', 'NEEDS_ATTENTION', 'PROBLEM');

-- AlterTable
ALTER TABLE "animals" ADD COLUMN     "shelterId" UUID;

-- CreateTable
CREATE TABLE "shelters" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "contactName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shelters_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adoption_applications" (
    "id" UUID NOT NULL,
    "animalId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "status" "AdoptionStatus" NOT NULL DEFAULT 'PENDING',
    "phone" TEXT NOT NULL,
    "housingType" "HousingType" NOT NULL,
    "isOwner" BOOLEAN NOT NULL,
    "landlordAllowsPets" BOOLEAN,
    "hasYard" BOOLEAN NOT NULL,
    "householdSize" INTEGER NOT NULL,
    "hasOtherPets" BOOLEAN NOT NULL,
    "otherPetsDetail" TEXT,
    "experience" TEXT NOT NULL,
    "motivation" TEXT NOT NULL,
    "hoursAlonePerDay" INTEGER NOT NULL,
    "agreesToFollowUp" BOOLEAN NOT NULL,
    "reviewNote" TEXT,
    "reviewedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "adoption_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "adoption_followups" (
    "id" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "afterDays" INTEGER NOT NULL,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "status" "FollowUpStatus" NOT NULL DEFAULT 'PENDING',
    "wellbeing" "Wellbeing",
    "note" TEXT,
    "doneAt" TIMESTAMP(3),
    "reportedById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "adoption_followups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shelters_name_key" ON "shelters"("name");

-- CreateIndex
CREATE INDEX "adoption_applications_animalId_status_idx" ON "adoption_applications"("animalId", "status");

-- CreateIndex
CREATE INDEX "adoption_applications_userId_createdAt_idx" ON "adoption_applications"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "adoption_applications_status_createdAt_idx" ON "adoption_applications"("status", "createdAt");

-- CreateIndex
CREATE INDEX "adoption_followups_status_dueAt_idx" ON "adoption_followups"("status", "dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "adoption_followups_applicationId_afterDays_key" ON "adoption_followups"("applicationId", "afterDays");

-- AddForeignKey
ALTER TABLE "animals" ADD CONSTRAINT "animals_shelterId_fkey" FOREIGN KEY ("shelterId") REFERENCES "shelters"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adoption_applications" ADD CONSTRAINT "adoption_applications_animalId_fkey" FOREIGN KEY ("animalId") REFERENCES "animals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adoption_applications" ADD CONSTRAINT "adoption_applications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adoption_applications" ADD CONSTRAINT "adoption_applications_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adoption_followups" ADD CONSTRAINT "adoption_followups_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "adoption_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "adoption_followups" ADD CONSTRAINT "adoption_followups_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Una solicitud viva por persona y animal; y un solo adoptante aprobado o entregado por animal.
CREATE UNIQUE INDEX "adoption_one_open_per_user_animal" ON "adoption_applications"("userId", "animalId") WHERE "status" IN ('PENDING', 'IN_REVIEW', 'APPROVED');
CREATE UNIQUE INDEX "adoption_one_winner_per_animal" ON "adoption_applications"("animalId") WHERE "status" IN ('APPROVED', 'COMPLETED');
ALTER TABLE "adoption_applications" ADD CONSTRAINT "adoption_values_check" CHECK ("householdSize" BETWEEN 1 AND 20 AND "hoursAlonePerDay" BETWEEN 0 AND 24 AND "agreesToFollowUp" = true);
ALTER TABLE "adoption_followups" ADD CONSTRAINT "adoption_followups_values_check" CHECK ("afterDays" > 0 AND (("status" = 'DONE') = ("doneAt" IS NOT NULL AND "wellbeing" IS NOT NULL)));
