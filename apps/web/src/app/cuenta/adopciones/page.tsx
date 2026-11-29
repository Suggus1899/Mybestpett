import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { FollowUpForm, WithdrawAdoptionButton } from '@/components/adoption-forms';
import { Pagination } from '@/components/catalog';
import { adoptionStatusLabel, wellbeingLabel } from '@/lib/adoptions';
import { api } from '@/lib/api';
import { formatDateTime } from '@/lib/format';
import { pageParam } from '@/lib/search-params';
import { getCurrentUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Mis adopciones', robots: { index: false } };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function Adoptions({ searchParams }: { searchParams: SearchParams }) {
  const user = await getCurrentUser();
  if (!user) redirect('/entrar?next=/cuenta/adopciones');
  const page = pageParam(await searchParams);
  const result = await api.myAdoptions({ page });
  return (
    <>
      <h1 className="mb-2 text-3xl">Mis adopciones</h1>
      <p className="mb-6 text-slate">
        El equipo evalúa cada solicitud y te avisa por correo. Puedes tener hasta 3 abiertas a la vez.
      </p>
      {result.items.length === 0 ? (
        <p className="rounded-[var(--radius-card)] border border-line bg-white p-6">
          Todavía no has pedido adoptar.{' '}
          <Link href="/animales?tipo=adopcion" className="font-bold text-petbf hover:underline">
            Ver animales en adopción
          </Link>
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {result.items.map((a) => {
            const open = a.status === 'PENDING' || a.status === 'IN_REVIEW' || a.status === 'APPROVED';
            return (
              <li
                key={a.id}
                aria-label={`Solicitud para adoptar a ${a.animal.name}`}
                className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-line bg-white p-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link href={`/animales/${a.animal.slug}`} className="font-display text-xl hover:underline">
                    {a.animal.name}
                  </Link>
                  <span className={a.status === 'APPROVED' || a.status === 'COMPLETED' ? 'font-bold text-petbf' : 'font-bold text-slate'}>
                    {adoptionStatusLabel[a.status]}
                  </span>
                </div>
                <p className="text-sm text-slate">Enviada el {formatDateTime(a.createdAt)}</p>
                {a.animal.shelter && (
                  <p className="text-sm text-slate">
                    Refugio: {a.animal.shelter.name}, {a.animal.shelter.city}
                  </p>
                )}
                {a.status === 'APPROVED' && (
                  <p role="status" className="rounded-[var(--radius-field)] bg-petbf-soft px-4 py-3">
                    ¡Aprobada! {a.animal.name} quedó reservado para ti. El equipo te contactará al {a.phone} para coordinar la entrega.
                  </p>
                )}
                {a.status === 'REJECTED' && a.reviewNote && <p>Motivo: {a.reviewNote}</p>}
                {a.followUps.length > 0 && (
                  <ul className="flex flex-col gap-3">
                    {a.followUps.map((f) => (
                      <li key={f.id} className="rounded-[var(--radius-field)] border border-line p-4">
                        <p className="font-bold">Seguimiento a los {f.afterDays} días</p>
                        {f.status === 'DONE' ? (
                          <p className="text-sm">
                            {f.wellbeing && wellbeingLabel[f.wellbeing]}: {f.note}
                          </p>
                        ) : f.isDue ? (
                          <FollowUpForm followUp={f} />
                        ) : (
                          <p className="text-sm text-slate">Te lo pediremos el {formatDateTime(f.dueAt)}.</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {open && <WithdrawAdoptionButton id={a.id} animalName={a.animal.name} />}
              </li>
            );
          })}
        </ul>
      )}
      <Pagination
        page={result.page}
        pageSize={result.pageSize}
        total={result.total}
        href={(pagina) => `/cuenta/adopciones?pagina=${pagina}`}
      />
      <p className="mt-8">
        <Link href="/cuenta" className="font-bold text-petbf hover:underline">
          Volver a mi cuenta
        </Link>
      </p>
    </>
  );
}

export default function AdoptionsPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-12">
      <div className="rounded-[var(--radius-card)] border border-line bg-white p-6 sm:p-8">
        <Suspense fallback={<p className="text-slate">Cargando…</p>}>
          <Adoptions searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}
