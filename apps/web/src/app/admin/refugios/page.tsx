import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ShelterForm } from '@/components/adoption-forms';
import { NoAccess } from '@/components/admin';
import { api } from '@/lib/api';
import { requireRoles } from '@/lib/guards';

export const metadata: Metadata = { title: 'Refugios' };

async function Shelters() {
  const { allowed } = await requireRoles(['ADOPTION_COORDINATOR'], '/admin/refugios');
  if (!allowed) return <NoAccess />;
  const shelters = await api.manageShelters();
  return (
    <>
      <h1 className="mb-2 text-3xl">Refugios aliados</h1>
      <p className="mb-6 text-slate">
        Los refugios activos aparecen en la ficha de los animales que traen. El contacto es interno y no se muestra al público.
      </p>
      <section aria-labelledby="nuevo-refugio" className="mb-8 rounded-[var(--radius-card)] border border-line bg-white p-5">
        <h2 id="nuevo-refugio" className="mb-3 text-xl">
          Nuevo refugio
        </h2>
        <ShelterForm />
      </section>
      {shelters.length === 0 ? (
        <p className="rounded-[var(--radius-card)] border border-line bg-white p-8 text-center font-bold">
          Todavía no hay refugios.
        </p>
      ) : (
        <ul className="flex flex-col gap-4">
          {shelters.map((s) => (
            <li key={s.id} aria-label={s.name} className="rounded-[var(--radius-card)] border border-line bg-white p-5">
              <details>
                <summary className="min-h-11 cursor-pointer content-center font-bold">
                  {s.name} · {s.city}, {s.state}
                  {!s.isActive && <span className="text-slate"> (inactivo)</span>}
                </summary>
                <div className="mt-4">
                  <ShelterForm shelter={s} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function SheltersPage() {
  return (
    <Suspense fallback={<p className="text-slate">Cargando refugios…</p>}>
      <Shelters />
    </Suspense>
  );
}
