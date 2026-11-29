import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service.js';
import type { AuthUser } from '../auth/auth.types.js';
import { paged, paginate } from '../common/pagination.js';
import { EmailService } from '../emails/email.service.js';
import { Prisma, type AdoptionStatus } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  FOLLOW_UP_DAYS,
  MAX_OPEN_APPLICATIONS,
  type CreateApplicationDto,
  type CreateShelterDto,
  type FollowUpReportDto,
  type ListFollowUpsQuery,
  type ListManageQuery,
  type ListMineQuery,
  type UpdateShelterDto,
} from './adoptions.schemas.js';

type Tx = Prisma.TransactionClient;

const DAY = 24 * 60 * 60 * 1000;
const OPEN: AdoptionStatus[] = ['PENDING', 'IN_REVIEW', 'APPROVED'];

const animalSelect = {
  id: true,
  name: true,
  slug: true,
  species: true,
  status: true,
  images: {
    orderBy: { sortOrder: 'asc' },
    take: 1,
    select: { url: true, alt: true },
  },
  shelter: { select: { name: true, city: true, state: true } },
} satisfies Prisma.AnimalSelect;

const mineInclude = {
  animal: { select: animalSelect },
  followUps: { orderBy: { afterDays: 'asc' } },
} satisfies Prisma.AdoptionApplicationInclude;

const manageInclude = {
  animal: { select: animalSelect },
  applicant: {
    select: { id: true, email: true, firstName: true, lastName: true },
  },
  reviewedBy: { select: { firstName: true, lastName: true } },
  followUps: { orderBy: { afterDays: 'asc' } },
} satisfies Prisma.AdoptionApplicationInclude;

function isUniqueViolation(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

@Injectable()
export class AdoptionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
  ) {}

  // ---------- Quien quiere adoptar ----------

  async create(user: AuthUser, dto: CreateApplicationDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        // Se bloquea al animal para que dos solicitudes o una aprobación no se pisen.
        await tx.$queryRaw`SELECT id FROM animals WHERE id = ${dto.animalId}::uuid FOR UPDATE`;
        const animal = await tx.animal.findUnique({
          where: { id: dto.animalId },
        });
        if (!animal || animal.listingType !== 'ADOPTION') {
          throw new NotFoundException('Animal no encontrado');
        }
        if (animal.status !== 'AVAILABLE') {
          throw new ConflictException(
            'Este animal ya no está disponible para adopción',
          );
        }
        const open = await tx.adoptionApplication.count({
          where: { userId: user.id, status: { in: OPEN } },
        });
        if (open >= MAX_OPEN_APPLICATIONS) {
          throw new ConflictException(
            `Puedes tener hasta ${MAX_OPEN_APPLICATIONS} solicitudes abiertas a la vez`,
          );
        }
        const { animalId: _animalId, ...answers } = dto;
        const application = await tx.adoptionApplication.create({
          data: {
            ...answers,
            landlordAllowsPets: dto.isOwner ? null : dto.landlordAllowsPets,
            otherPetsDetail: dto.hasOtherPets ? dto.otherPetsDetail : null,
            animalId: animal.id,
            userId: user.id,
          },
          include: mineInclude,
        });
        await this.audit.record(
          {
            actorId: user.id,
            action: 'adoption.requested',
            entityType: 'adoption_application',
            entityId: application.id,
            metadata: { animalId: animal.id },
          },
          tx,
        );
        return application;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'Ya tienes una solicitud abierta para este animal',
        );
      }
      throw error;
    }
  }

  async listMine(userId: string, query: ListMineQuery) {
    const where = { userId };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.adoptionApplication.findMany({
        where,
        include: mineInclude,
        orderBy: { createdAt: 'desc' },
        ...paginate(query.page, query.pageSize),
      }),
      this.prisma.adoptionApplication.count({ where }),
    ]);
    // `isDue` evita que la web tenga que comparar fechas con su propio reloj.
    const now = Date.now();
    const withDue = items.map((a) => ({
      ...a,
      followUps: a.followUps.map((f) => ({
        ...f,
        isDue: f.status === 'PENDING' && f.dueAt.getTime() <= now,
      })),
    }));
    return paged(withDue, total, query.page, query.pageSize);
  }

  async withdraw(user: AuthUser, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const application = await this.lock(tx, id);
      if (application.userId !== user.id) {
        throw new NotFoundException('Solicitud no encontrada');
      }
      if (!OPEN.includes(application.status)) {
        throw new ConflictException('Esta solicitud ya no se puede retirar');
      }
      await this.releaseAnimal(tx, application);
      const updated = await tx.adoptionApplication.update({
        where: { id },
        data: { status: 'WITHDRAWN', decidedAt: new Date() },
        include: mineInclude,
      });
      await this.audit.record(
        {
          actorId: user.id,
          action: 'adoption.withdrawn',
          entityType: 'adoption_application',
          entityId: id,
          metadata: { from: application.status },
        },
        tx,
      );
      return updated;
    });
  }

  // La persona que adoptó cuenta cómo va el animal.
  async reportFollowUp(user: AuthUser, id: string, dto: FollowUpReportDto) {
    const followUp = await this.prisma.adoptionFollowUp.findUnique({
      where: { id },
      include: { application: { select: { userId: true } } },
    });
    if (!followUp || followUp.application.userId !== user.id) {
      throw new NotFoundException('Seguimiento no encontrado');
    }
    return this.finishFollowUp(user, id, dto, 'adoption.followup_reported');
  }

  // ---------- Equipo de adopciones ----------

  async listManage(query: ListManageQuery) {
    const where: Prisma.AdoptionApplicationWhereInput = {
      ...(query.status && { status: query.status }),
      ...(query.animalId && { animalId: query.animalId }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.adoptionApplication.findMany({
        where,
        include: manageInclude,
        orderBy: { createdAt: 'asc' },
        ...paginate(query.page, query.pageSize),
      }),
      this.prisma.adoptionApplication.count({ where }),
    ]);
    return paged(items, total, query.page, query.pageSize);
  }

  async getManage(id: string) {
    const application = await this.prisma.adoptionApplication.findUnique({
      where: { id },
      include: manageInclude,
    });
    if (!application) throw new NotFoundException('Solicitud no encontrada');
    return application;
  }

  startReview(actor: AuthUser, id: string) {
    return this.decide(actor, id, 'review', async (_tx, application) => {
      if (application.status !== 'PENDING') {
        throw new ConflictException('Solo se evalúan solicitudes recibidas');
      }
      return { status: 'IN_REVIEW' };
    });
  }

  approve(actor: AuthUser, id: string) {
    return this.decide(actor, id, 'approve', async (tx, application) => {
      if (!['PENDING', 'IN_REVIEW'].includes(application.status)) {
        throw new ConflictException(
          'Solo se aprueban solicitudes recibidas o en evaluación',
        );
      }
      const reserved = await tx.animal.updateMany({
        where: { id: application.animalId, status: 'AVAILABLE' },
        data: { status: 'RESERVED' },
      });
      if (reserved.count === 0) {
        throw new ConflictException(
          'El animal ya no está disponible: otra solicitud lo tiene reservado o ya se entregó',
        );
      }
      return { status: 'APPROVED', decidedAt: new Date() };
    }, true);
  }

  reject(actor: AuthUser, id: string, reason: string) {
    return this.decide(
      actor,
      id,
      'reject',
      async (tx, application) => {
        if (!OPEN.includes(application.status)) {
          throw new ConflictException('Esta solicitud ya no se puede rechazar');
        }
        await this.releaseAnimal(tx, application);
        return {
          status: 'REJECTED',
          reviewNote: reason,
          decidedAt: new Date(),
        };
      },
      false,
      reason,
    );
  }

  // La entrega: el animal queda adoptado y se agendan los seguimientos.
  complete(actor: AuthUser, id: string) {
    return this.decide(actor, id, 'complete', async (tx, application) => {
      if (application.status !== 'APPROVED') {
        throw new ConflictException('Solo se entregan solicitudes aprobadas');
      }
      await tx.animal.update({
        where: { id: application.animalId },
        data: { status: 'ADOPTED' },
      });
      // Las demás solicitudes abiertas por este animal ya no pueden seguir.
      await tx.adoptionApplication.updateMany({
        where: {
          animalId: application.animalId,
          id: { not: application.id },
          status: { in: OPEN },
        },
        data: {
          status: 'REJECTED',
          reviewNote: 'El animal ya fue adoptado por otra persona',
          decidedAt: new Date(),
        },
      });
      const now = new Date();
      await tx.adoptionFollowUp.createMany({
        data: FOLLOW_UP_DAYS.map((afterDays) => ({
          applicationId: application.id,
          afterDays,
          dueAt: new Date(now.getTime() + afterDays * DAY),
        })),
      });
      return { status: 'COMPLETED', completedAt: now };
    });
  }

  async listFollowUps(query: ListFollowUpsQuery) {
    const where: Prisma.AdoptionFollowUpWhereInput = {
      status: query.status,
      ...(query.due && { dueAt: { lte: new Date() } }),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.adoptionFollowUp.findMany({
        where,
        include: {
          application: {
            select: {
              id: true,
              phone: true,
              animal: { select: { name: true, slug: true } },
              applicant: {
                select: { firstName: true, lastName: true, email: true },
              },
            },
          },
        },
        orderBy: { dueAt: 'asc' },
        ...paginate(query.page, query.pageSize),
      }),
      this.prisma.adoptionFollowUp.count({ where }),
    ]);
    return paged(items, total, query.page, query.pageSize);
  }

  async completeFollowUp(actor: AuthUser, id: string, dto: FollowUpReportDto) {
    const found = await this.prisma.adoptionFollowUp.findUnique({
      where: { id },
    });
    if (!found) throw new NotFoundException('Seguimiento no encontrado');
    return this.finishFollowUp(actor, id, dto, 'adoption.followup_completed');
  }

  // ---------- Refugios aliados ----------

  listShelters(onlyActive: boolean) {
    return this.prisma.shelter.findMany({
      where: onlyActive ? { isActive: true } : {},
      orderBy: { name: 'asc' },
      ...(onlyActive && {
        select: { id: true, name: true, city: true, state: true },
      }),
    });
  }

  async createShelter(actor: AuthUser, dto: CreateShelterDto) {
    try {
      const shelter = await this.prisma.shelter.create({ data: dto });
      await this.audit.record({
        actorId: actor.id,
        action: 'shelter.created',
        entityType: 'shelter',
        entityId: shelter.id,
      });
      return shelter;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Ya existe un refugio con ese nombre');
      }
      throw error;
    }
  }

  async updateShelter(actor: AuthUser, id: string, dto: UpdateShelterDto) {
    try {
      const shelter = await this.prisma.shelter.update({
        where: { id },
        data: dto,
      });
      await this.audit.record({
        actorId: actor.id,
        action: 'shelter.updated',
        entityType: 'shelter',
        entityId: id,
        metadata: { fields: Object.keys(dto) },
      });
      return shelter;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Ya existe un refugio con ese nombre');
      }
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException('Refugio no encontrado');
      }
      throw error;
    }
  }

  // ---------- Internos ----------

  // Bloquea la solicitud y su animal, siempre en el mismo orden.
  private async lock(tx: Tx, id: string) {
    const rows = await tx.$queryRaw<{ animalId: string }[]>`
      SELECT "animalId" FROM adoption_applications WHERE id = ${id}::uuid`;
    if (rows.length === 0) {
      throw new NotFoundException('Solicitud no encontrada');
    }
    await tx.$queryRaw`SELECT id FROM animals WHERE id = ${rows[0]!.animalId}::uuid FOR UPDATE`;
    return tx.adoptionApplication.findUniqueOrThrow({ where: { id } });
  }

  // Si la solicitud tenía al animal reservado, vuelve a estar disponible.
  private async releaseAnimal(
    tx: Tx,
    application: { animalId: string; status: AdoptionStatus },
  ) {
    if (application.status !== 'APPROVED') return;
    await tx.animal.updateMany({
      where: { id: application.animalId, status: 'RESERVED' },
      data: { status: 'AVAILABLE' },
    });
  }

  private async decide(
    actor: AuthUser,
    id: string,
    action: string,
    change: (
      tx: Tx,
      application: Prisma.AdoptionApplicationGetPayload<object>,
    ) => Promise<Prisma.AdoptionApplicationUncheckedUpdateInput>,
    notifyApproved = false,
    reason?: string,
  ) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const application = await this.lock(tx, id);
        // Nadie gestiona su propia solicitud.
        if (application.userId === actor.id) {
          throw new ForbiddenException('No puedes gestionar tu propia solicitud');
        }
        const data = await change(tx, application);
        const updated = await tx.adoptionApplication.update({
          where: { id },
          data: { ...data, reviewedById: actor.id },
          include: manageInclude,
        });
        await this.audit.record(
          {
            actorId: actor.id,
            action: `adoption.${action}`,
            entityType: 'adoption_application',
            entityId: id,
            metadata: {
              from: application.status,
              to: updated.status,
              ...(reason && { reason }),
            },
          },
          tx,
        );
        if (notifyApproved) {
          await this.email.adoptionDecision(
            tx,
            application.userId,
            updated.animal.name,
            { approved: true },
          );
        } else if (reason) {
          await this.email.adoptionDecision(
            tx,
            application.userId,
            updated.animal.name,
            { approved: false, reason },
          );
        }
        return updated;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'Este animal ya tiene una solicitud aprobada',
        );
      }
      throw error;
    }
  }

  private async finishFollowUp(
    actor: AuthUser,
    id: string,
    dto: FollowUpReportDto,
    action: string,
  ) {
    const done = await this.prisma.adoptionFollowUp.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: 'DONE',
        wellbeing: dto.wellbeing,
        note: dto.note,
        doneAt: new Date(),
        reportedById: actor.id,
      },
    });
    if (done.count === 0) {
      throw new ConflictException('Este seguimiento ya está registrado');
    }
    await this.audit.record({
      actorId: actor.id,
      action,
      entityType: 'adoption_followup',
      entityId: id,
      metadata: { wellbeing: dto.wellbeing },
    });
    return this.prisma.adoptionFollowUp.findUniqueOrThrow({ where: { id } });
  }
}
