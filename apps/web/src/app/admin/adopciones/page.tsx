import type { Metadata } from 'next';
import Link from 'next/link';
import { Suspense } from 'react';
import { FollowUpForm, ManageAdoption } from '@/components/adoption-forms';
import { NoAccess } from '@/components/admin';
import { Pagination } from '@/components/catalog';
import { adoptionStatusLabel } from '@/lib/adoptions';
import { api, type AdoptionStatus } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { requireRoles } from '@/lib/guards';
import { enumParam, pageParam } from '@/lib/search-params';

export const metadata: Metadata = { title: 'Adopciones' };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const TABS = ['PENDING', 'IN_REVIEW', 'APPROVED', 'COMPLETED', 'REJECTED', 'WITHDRAWN', 'SEGUIMIENTOS'] as const;
const housing = { HOUSE: 'Casa', APARTMENT: 'Apartamento', FARM: 'Finca o quinta', OTHER: 'Otro' } as const;
const yesNo = (v: boolean) => (v ? 'Sí' : 'No');

async function Adoptions({ searchParams }: { searchParams: SearchParams }) {
  const { allowed } = await requireRoles(['ADOPTION_COORDINATOR'], '/admin/adopciones');
  if (!allowed) return <NoAccess />;
  const raw = await searchParams;
  const tab = enumParam(raw, 'estado', TABS) ?? 'PENDING';
  const page = pageParam(raw);
  const href = (t: string, pagina?: number) => `/admin/adopciones?estado=${t}${pagina ? `&pagina=${pagina}` : ''}`;

  return (
    <>
      <h1 className="mb-2 text-3xl">Adopciones</h1>
      <p className="mb-6 text-slate">
        Evalúa las solicitudes, reserva al animal al aprobar y registra la entrega: ahí se agendan los seguimientos a los
        7, 30 y 90 días. Nadie gestiona su propia solicitud.
      </p>
      <nav aria-label="Estado de la solicitud" className="mb-6 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link
            key={t}
            href={href(t)}
            aria-current={t === tab ? 'page' : undefined}
            className={`inline-flex min-h-11 items-center rounded-full border px-4 font-bold ${
              t === tab ? 'border-petbf bg-petbf text-white' : 'border-line bg-white'
            }`}
          >
            {t === 'SEGUIMIENTOS' ? 'Seguimientos' : adoptionStatusLabel[t as AdoptionStatus]}
          </Link>
        ))}
      </nav>
      {tab === 'SEGUIMIENTOS' ? <FollowUps page={page} href={href} /> : <Applications status={tab} page={page} href={href} />}
    </>
  );
}

async function Applications({
  status,
  page,
  href,
}: {
  status: AdoptionStatus;
  page: number;
  href: (t: string, pagina?: number) => string;
}) {
  const result = await api.manageAdoptions({ status, page });
  if (result.items.length === 0) {
    return (
      <p className="rounded-[var(--radius-card)] border border-line bg-white p-8 text-center font-bold">
        No hay solicitudes en este estado.
      </p>
    );
  }
  return (
    <>
      <ul className="flex flex-col gap-4">
        {result.items.map((a) => (
          <li
            key={a.id}
            aria-label={`Solicitud de ${a.applicant?.firstName} ${a.applicant?.lastName} para ${a.animal.name}`}
            className="grid gap-4 rounded-[var(--radius-card)] border border-line bg-white p-5 lg:grid-cols-[2fr_1fr]"
          >
            <div className="flex flex-col gap-2">
              <p>
                <Link href={`/animales/${a.animal.slug}`} className="font-display text-xl text-petbf hover:underline">
                  {a.animal.name}
                </Link>{' '}
                <span className="text-slate">· {adoptionStatusLabel[a.status]}</span>
              </p>
              <p className="text-sm text-slate">
                {a.applicant?.firstName} {a.applicant?.lastName} · {a.applicant?.email} · {a.phone} ·{' '}
                {formatDateTime(a.createdAt)}
              </p>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
                <dt className="text-slate">Vivienda</dt>
                <dd className="sm:col-span-2">
                  {housing[a.housingType]}, {a.isOwner ? 'propia' : `alquilada (casero ${a.landlordAllowsPets ? 'permite' : 'no permite'} mascotas)`}
                </dd>
                <dt className="text-slate">Patio</dt>
                <dd className="sm:col-span-2">{yesNo(a.hasYard)}</dd>
                <dt className="text-slate">Personas en casa</dt>
                <dd className="sm:col-span-2">{a.householdSize}</dd>
                <dt className="text-slate">Horas solo al día</dt>
                <dd className="sm:col-span-2">{a.hoursAlonePerDay}</dd>
                <dt className="text-slate">Otras mascotas</dt>
                <dd className="sm:col-span-2">{a.hasOtherPets ? a.otherPetsDetail : 'No'}</dd>
              </dl>
              <p className="whitespace-pre-line text-sm">
                <span className="font-bold">Experiencia: </span>
                {a.experience}
              </p>
              <p className="whitespace-pre-line text-sm">
                <span className="font-bold">Motivo: </span>
                {a.motivation}
              </p>
              {a.reviewNote && <p className="text-sm text-danger">Nota: {a.reviewNote}</p>}
              {a.reviewedBy && (
                <p className="text-sm text-slate">
                  Gestionada por {a.reviewedBy.firstName} {a.reviewedBy.lastName}
                </p>
              )}
              {a.followUps.length > 0 && (
                <p className="text-sm text-slate">
                  Seguimientos: {a.followUps.filter((f) => f.status === 'DONE').length} de {a.followUps.length} hechos
                </p>
              )}
            </div>
            <ManageAdoption application={a} />
          </li>
        ))}
      </ul>
      <Pagination page={result.page} pageSize={result.pageSize} total={result.total} href={(pagina) => href(status, pagina)} />
    </>
  );
}

async function FollowUps({ page, href }: { page: number; href: (t: string, pagina?: number) => string }) {
  const result = await api.manageFollowUps({ status: 'PENDING', due: 'true', page });
  return (
    <>
      <p className="mb-4 text-slate">Seguimientos vencidos que nadie ha registrado todavía.</p>
      {result.items.length === 0 ? (
        <p className="rounded-[var(--radius-card)] border border-line bg-white p-8 text-center font-bold">
          No hay seguimientos vencidos.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {result.items.map((f) => (
            <li
              key={f.id}
              aria-label={`Seguimiento a los ${f.afterDays} días de ${f.application.animal.name}`}
              className="grid gap-4 rounded-[var(--radius-card)] border border-line bg-white p-5 md:grid-cols-[1fr_1fr]"
            >
              <div>
                <p className="font-display text-xl">
                  {f.application.animal.name} · {f.afterDays} días
                </p>
                <p className="text-sm text-slate">
                  {f.application.applicant.firstName} {f.application.applicant.lastName} · {f.application.applicant.email} ·{' '}
                  {f.application.phone}
                </p>
                <p className="text-sm text-slate">Venció el {formatDateTime(f.dueAt)}</p>
              </div>
              <FollowUpForm followUp={f} staff />
            </li>
          ))}
        </ul>
      )}
      <Pagination page={result.page} pageSize={result.pageSize} total={result.total} href={(pagina) => href('SEGUIMIENTOS', pagina)} />
    </>
  );
}

export default function AdoptionsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <Suspense fallback={<p className="text-slate">Cargando adopciones…</p>}>
      <Adoptions searchParams={searchParams} />
    </Suspense>
  );
}
