import { z } from 'zod';
import { phoneSchema } from '../auth/auth.schemas.js';
import { paginationShape } from '../common/pagination.js';
import {
  AdoptionStatus,
  FollowUpStatus,
  HousingType,
  Wellbeing,
} from '../generated/prisma/enums.js';

export const MAX_OPEN_APPLICATIONS = 3;
// Días después de la entrega en que se revisa cómo va el animal.
export const FOLLOW_UP_DAYS = [7, 30, 90] as const;

const text = (min: number, max: number, label: string) =>
  z
    .string()
    .trim()
    .min(min, `${label}: escribe al menos ${min} caracteres`)
    .max(max, `${label}: máximo ${max} caracteres`);

export const createApplicationSchema = z
  .object({
    animalId: z.uuid('Id inválido'),
    phone: phoneSchema,
    housingType: z.enum(HousingType),
    isOwner: z.boolean(),
    landlordAllowsPets: z.boolean().nullable().optional(),
    hasYard: z.boolean(),
    householdSize: z
      .number()
      .int('Debe ser un número entero')
      .min(1, 'Mínimo 1 persona')
      .max(20, 'Máximo 20 personas'),
    hasOtherPets: z.boolean(),
    otherPetsDetail: text(1, 500, 'Tus otras mascotas').nullable().optional(),
    experience: text(10, 1000, 'Tu experiencia'),
    motivation: text(10, 1000, 'Tu motivo'),
    hoursAlonePerDay: z
      .number()
      .int('Debe ser un número entero')
      .min(0, 'Mínimo 0 horas')
      .max(24, 'Máximo 24 horas'),
    agreesToFollowUp: z.literal(true, {
      error: 'Debes aceptar el seguimiento después de la adopción',
    }),
  })
  // Quien alquila necesita el permiso del dueño; quien tiene otras mascotas, contarlas.
  .refine((v) => v.isOwner || v.landlordAllowsPets != null, {
    message: 'Indica si tu casero permite mascotas',
    path: ['landlordAllowsPets'],
  })
  .refine((v) => !v.hasOtherPets || Boolean(v.otherPetsDetail), {
    message: 'Cuéntanos qué mascotas tienes',
    path: ['otherPetsDetail'],
  });

export const listMineSchema = z.object({ ...paginationShape });

export const listManageSchema = z.object({
  ...paginationShape,
  status: z.enum(AdoptionStatus).optional(),
  animalId: z.uuid('Id inválido').optional(),
});

export const rejectSchema = z.object({
  reason: text(5, 500, 'El motivo'),
});

export const noteSchema = z.object({
  note: text(1, 500, 'La nota').optional(),
});

export const followUpReportSchema = z.object({
  wellbeing: z.enum(Wellbeing),
  note: text(1, 1000, 'El comentario'),
});

export const listFollowUpsSchema = z.object({
  ...paginationShape,
  status: z.enum(FollowUpStatus).default('PENDING'),
  // Solo las que ya vencieron.
  due: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

const shelterFields = z.object({
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().min(1).max(80),
  state: z.string().trim().min(1).max(80),
  contactName: z.string().trim().min(1).max(120).nullable().optional(),
  email: z.email().max(160).nullable().optional(),
  phone: phoneSchema.nullable().optional(),
  notes: z.string().trim().min(1).max(1000).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const createShelterSchema = shelterFields;
export const updateShelterSchema = shelterFields
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Nada que actualizar');

export type CreateApplicationDto = z.infer<typeof createApplicationSchema>;
export type ListMineQuery = z.infer<typeof listMineSchema>;
export type ListManageQuery = z.infer<typeof listManageSchema>;
export type FollowUpReportDto = z.infer<typeof followUpReportSchema>;
export type ListFollowUpsQuery = z.infer<typeof listFollowUpsSchema>;
export type CreateShelterDto = z.infer<typeof createShelterSchema>;
export type UpdateShelterDto = z.infer<typeof updateShelterSchema>;
