import type { AdoptionStatus, Wellbeing } from './api';

export const adoptionStatusLabel: Record<AdoptionStatus, string> = {
  PENDING: 'Recibida',
  IN_REVIEW: 'En evaluación',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada',
  WITHDRAWN: 'Retirada',
  COMPLETED: 'Adopción completada',
};

export const wellbeingLabel: Record<Wellbeing, string> = {
  GOOD: 'Muy bien',
  NEEDS_ATTENTION: 'Necesita atención',
  PROBLEM: 'Hay un problema',
};
