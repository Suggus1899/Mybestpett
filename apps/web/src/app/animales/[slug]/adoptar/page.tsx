import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { Suspense } from 'react';
import { AdoptionForm } from '@/components/adoption-forms';
import { api } from '@/lib/api';
import { getCurrentUser } from '@/lib/session';

export const metadata: Metadata = { title: 'Solicitud de adopción', robots: { index: false } };

async function Apply({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(`/entrar?next=${encodeURIComponent(`/animales/${slug}/adoptar`)}`);
  const animal = await api.animal(slug);
  if (animal.listingType !== 'ADOPTION' || animal.status !== 'AVAILABLE') notFound();
  return (
    <>
      <h1 className="mb-2 text-3xl">Quiero adoptar a {animal.name}</h1>
      <p className="mb-6 text-slate">
        Cuéntanos sobre ti y tu hogar. El equipo revisa cada solicitud con cuidado y te responde por correo.{' '}
        <Link href={`/animales/${animal.slug}`} className="font-bold text-petbf hover:underline">
          Volver a la ficha
        </Link>
      </p>
      <AdoptionForm animalId={animal.id} animalName={animal.name} />
    </>
  );
}

export default function ApplyPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-12">
      <div className="rounded-[var(--radius-card)] border border-line bg-white p-6 sm:p-8">
        <Suspense fallback={<p className="text-slate">Cargando…</p>}>
          <Apply params={params} />
        </Suspense>
      </div>
    </div>
  );
}
