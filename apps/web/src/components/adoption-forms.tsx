'use client';

import { useActionState, useState } from 'react';
import { wellbeingLabel } from '@/lib/adoptions';
import type { AdoptionApplication, AdoptionFollowUp, Shelter } from '@/lib/api';
import { keepValues } from '@/lib/keep-values';
import {
  createAdoptionAction,
  manageAdoptionAction,
  reportFollowUpAction,
  saveShelterAction,
  withdrawAdoptionAction,
  type ActionState,
} from '@/lib/shop-actions';
import { Button, Field, inputClass, Notice } from './ui';

function YesNo({
  legend,
  name,
  value,
  onChange,
  defaultValue,
}: {
  legend: string;
  name: string;
  value?: boolean | null;
  onChange?: (value: boolean) => void;
  defaultValue?: string;
}) {
  const current = value == null ? defaultValue : String(value);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="font-bold">{legend}</legend>
      <div className="flex gap-6">
        {[
          ['true', 'Sí'],
          ['false', 'No'],
        ].map(([v, label]) => (
          <label key={v} className="flex min-h-11 items-center gap-2">
            <input
              type="radio"
              name={name}
              value={v}
              required
              checked={onChange ? current === v : undefined}
              defaultChecked={onChange ? undefined : defaultValue === v}
              onChange={() => onChange?.(v === 'true')}
              className="size-5"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function TextArea({
  label,
  id,
  name,
  defaultValue,
  hint,
  min,
  max,
}: {
  label: string;
  id: string;
  name: string;
  defaultValue?: string;
  hint?: string;
  min: number;
  max: number;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-bold">
        {label}
      </label>
      <textarea
        id={id}
        name={name}
        required
        minLength={min}
        maxLength={max}
        rows={3}
        defaultValue={defaultValue}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={`${inputClass} py-2`}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-sm text-slate">
          {hint}
        </p>
      )}
    </div>
  );
}

// Cuestionario para adoptar. La respuesta no es automática: el equipo la evalúa.
export function AdoptionForm({ animalId, animalName }: { animalId: string; animalName: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createAdoptionAction, {});
  const f = state.fields;
  const [isOwner, setIsOwner] = useState<boolean | null>(f?.isOwner ? f.isOwner === 'true' : null);
  const [hasOtherPets, setHasOtherPets] = useState<boolean | null>(f?.hasOtherPets ? f.hasOtherPets === 'true' : null);
  return (
    <form onSubmit={keepValues(action)} aria-label={`Solicitud para adoptar a ${animalName}`} className="flex flex-col gap-5">
      <Notice error={state.error} />
      <input type="hidden" name="animalId" value={animalId} />
      <Field
        label="Teléfono de contacto"
        id="adopt-phone"
        name="phone"
        type="tel"
        required
        autoComplete="tel"
        defaultValue={f?.phone}
        hint="Te llamará el equipo de adopciones."
      />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="adopt-housing" className="font-bold">
          Dónde vives
        </label>
        <select id="adopt-housing" name="housingType" required defaultValue={f?.housingType ?? ''} className={inputClass}>
          <option value="" disabled>
            Elige una opción
          </option>
          <option value="HOUSE">Casa</option>
          <option value="APARTMENT">Apartamento</option>
          <option value="FARM">Finca o quinta</option>
          <option value="OTHER">Otro</option>
        </select>
      </div>
      <YesNo legend="¿La vivienda es propia?" name="isOwner" value={isOwner} onChange={setIsOwner} />
      {isOwner === false && (
        <YesNo legend="¿Tu casero permite tener mascotas?" name="landlordAllowsPets" defaultValue={f?.landlordAllowsPets} />
      )}
      <YesNo legend="¿Tiene patio o jardín?" name="hasYard" defaultValue={f?.hasYard} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Personas que viven en casa"
          id="adopt-household"
          name="householdSize"
          type="number"
          required
          min={1}
          max={20}
          defaultValue={f?.householdSize}
        />
        <Field
          label="Horas al día que estaría solo"
          id="adopt-hours"
          name="hoursAlonePerDay"
          type="number"
          required
          min={0}
          max={24}
          defaultValue={f?.hoursAlonePerDay}
        />
      </div>
      <YesNo legend="¿Tienes otras mascotas?" name="hasOtherPets" value={hasOtherPets} onChange={setHasOtherPets} />
      {hasOtherPets && (
        <TextArea label="Cuéntanos cuáles" id="adopt-pets" name="otherPetsDetail" defaultValue={f?.otherPetsDetail} min={1} max={500} />
      )}
      <TextArea label="Tu experiencia con animales" id="adopt-experience" name="experience" defaultValue={f?.experience} min={10} max={1000} />
      <TextArea
        label={`¿Por qué quieres adoptar a ${animalName}?`}
        id="adopt-motivation"
        name="motivation"
        defaultValue={f?.motivation}
        min={10}
        max={1000}
      />
      <label className="flex gap-3">
        <input type="checkbox" name="agreesToFollowUp" required className="mt-1 size-5" />
        <span>Acepto que el equipo me contacte después de la adopción para saber cómo está el animal.</span>
      </label>
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Enviando…' : 'Enviar solicitud'}
      </Button>
    </form>
  );
}

export function WithdrawAdoptionButton({ id, animalName }: { id: string; animalName: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(withdrawAdoptionAction, {});
  return (
    <form action={action} className="flex flex-col gap-2">
      <Notice error={state.error} ok={state.ok} />
      <input type="hidden" name="id" value={id} />
      <Button type="submit" variant="secondary" disabled={pending} className="self-start" aria-label={`Retirar solicitud de ${animalName}`}>
        Retirar solicitud
      </Button>
    </form>
  );
}

// Cómo va el animal: lo llena quien adoptó o, por teléfono, el equipo.
export function FollowUpForm({ followUp, staff = false }: { followUp: AdoptionFollowUp; staff?: boolean }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(reportFollowUpAction, {});
  const id = `fu-${followUp.id}`;
  return (
    <form onSubmit={keepValues(action)} aria-label={`Seguimiento a los ${followUp.afterDays} días`} className="flex flex-col gap-3">
      <Notice error={state.error} ok={state.ok} />
      <input type="hidden" name="id" value={followUp.id} />
      {staff && <input type="hidden" name="staff" value="1" />}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-w`} className="font-bold">
          ¿Cómo está?
        </label>
        <select id={`${id}-w`} name="wellbeing" required defaultValue={state.fields?.wellbeing ?? ''} className={inputClass}>
          <option value="" disabled>
            Elige una opción
          </option>
          {Object.entries(wellbeingLabel).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <TextArea label="Cuéntanos" id={`${id}-n`} name="note" defaultValue={state.fields?.note} min={1} max={1000} />
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Guardando…' : 'Guardar seguimiento'}
      </Button>
    </form>
  );
}

// Acciones del equipo según el estado de la solicitud.
export function ManageAdoption({ application }: { application: AdoptionApplication }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(manageAdoptionAction, {});
  const { id, status } = application;
  const name = application.animal.name;
  const simple = (act: string, label: string, variant: 'primary' | 'secondary' = 'primary') => (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="action" value={act} />
      <Button type="submit" variant={variant} disabled={pending} aria-label={`${label} la solicitud de ${name}`}>
        {label}
      </Button>
    </form>
  );
  const open = status === 'PENDING' || status === 'IN_REVIEW' || status === 'APPROVED';
  return (
    <div className="flex flex-col gap-3">
      <Notice error={state.error} ok={state.ok} />
      <div className="flex flex-wrap gap-2">
        {status === 'PENDING' && simple('review', 'Evaluar', 'secondary')}
        {(status === 'PENDING' || status === 'IN_REVIEW') && simple('approve', 'Aprobar')}
        {status === 'APPROVED' && simple('complete', 'Registrar entrega')}
      </div>
      {open && (
        <form onSubmit={keepValues(action)} className="flex flex-col gap-2">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="action" value="reject" />
          <Field
            label="Motivo del rechazo"
            id={`reject-${id}`}
            name="reason"
            required
            minLength={5}
            maxLength={500}
            defaultValue={state.fields?.reason}
            hint="Quien pidió adoptar lo verá en un correo."
          />
          <Button type="submit" variant="secondary" disabled={pending} className="self-start" aria-label={`Rechazar la solicitud de ${name}`}>
            Rechazar
          </Button>
        </form>
      )}
    </div>
  );
}

export function ShelterForm({ shelter }: { shelter?: Shelter }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(saveShelterAction, {});
  const f = state.fields;
  const v = (key: keyof Shelter) => f?.[key] ?? (shelter?.[key] as string | null | undefined) ?? '';
  const prefix = shelter ? `shelter-${shelter.id}` : 'shelter-new';
  return (
    <form
      onSubmit={keepValues(action)}
      aria-label={shelter ? `Editar ${shelter.name}` : 'Nuevo refugio'}
      className="grid gap-3 sm:grid-cols-2"
    >
      <div className="sm:col-span-2">
        <Notice error={state.error} ok={state.ok} />
      </div>
      {shelter && <input type="hidden" name="id" value={shelter.id} />}
      <Field label="Nombre" id={`${prefix}-name`} name="name" required minLength={2} maxLength={120} defaultValue={v('name')} />
      <Field label="Ciudad" id={`${prefix}-city`} name="city" required maxLength={80} defaultValue={v('city')} />
      <Field label="Estado" id={`${prefix}-state`} name="state" required maxLength={80} defaultValue={v('state')} />
      <Field label="Persona de contacto" id={`${prefix}-contact`} name="contactName" maxLength={120} defaultValue={v('contactName')} />
      <Field label="Correo" id={`${prefix}-email`} name="email" type="email" maxLength={160} defaultValue={v('email')} />
      <Field label="Teléfono" id={`${prefix}-phone`} name="phone" type="tel" defaultValue={v('phone')} />
      <div className="sm:col-span-2">
        <Field label="Notas internas" id={`${prefix}-notes`} name="notes" maxLength={1000} defaultValue={v('notes')} />
      </div>
      {shelter && (
        <label className="flex min-h-11 items-center gap-2 sm:col-span-2">
          <input type="checkbox" name="isActive" defaultChecked={shelter.isActive} className="size-5" />
          Activo (se muestra en las fichas de adopción)
        </label>
      )}
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? 'Guardando…' : shelter ? 'Guardar cambios' : 'Crear refugio'}
      </Button>
    </form>
  );
}
