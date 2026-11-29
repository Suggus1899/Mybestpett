import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import type { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp, loginAs, resetDb } from './helpers.js';

const DAY = 24 * 60 * 60 * 1000;

// Adopción: solicitud con cuestionario, evaluación, entrega, seguimiento y refugios.
describe('Adopciones (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const api = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  let ana: { id: string; token: string };
  let luis: { id: string; token: string };
  let staff: { id: string; token: string };
  let rex: { id: string };
  let sale: { id: string };

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });
  afterAll(async () => {
    await resetDb(prisma);
    await app.close();
  });

  const makeAnimal = (name: string, extra: object = {}) =>
    prisma.animal.create({
      data: {
        name,
        slug: `${name.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}`,
        listingType: 'ADOPTION',
        species: 'DOG',
        description: 'Busca hogar',
        ...extra,
      },
    });

  beforeEach(async () => {
    await resetDb(prisma);
    ana = await loginAs(app, prisma, []);
    luis = await loginAs(app, prisma, []);
    staff = await loginAs(app, prisma, ['ADOPTION_COORDINATOR']);
    rex = await makeAnimal('Rex');
    sale = await makeAnimal('Gala', { listingType: 'SALE', priceUsdCents: 5000 });
  });

  const answers = (animalId: string, overrides: object = {}) => ({
    animalId,
    phone: '0412-1234567',
    housingType: 'HOUSE',
    isOwner: true,
    hasYard: true,
    householdSize: 3,
    hasOtherPets: false,
    experience: 'Tuve dos perros por diez años',
    motivation: 'Quiero darle un hogar a un animal que lo necesita',
    hoursAlonePerDay: 4,
    agreesToFollowUp: true,
    ...overrides,
  });
  const apply = (animalId: string, token = ana.token, overrides: object = {}) =>
    api().post('/v1/adoptions').set(auth(token)).send(answers(animalId, overrides));
  const manage = (id: string, action: string, body: object = {}, token = staff.token) =>
    api().post(`/v1/manage/adoptions/${id}/${action}`).set(auth(token)).send(body);
  const statusOf = async (id: string) =>
    (await prisma.adoptionApplication.findUniqueOrThrow({ where: { id } })).status;
  const animalStatus = async (id: string) =>
    (await prisma.animal.findUniqueOrThrow({ where: { id } })).status;

  describe('solicitud', () => {
    it('se crea con el cuestionario y aparece en las mías', async () => {
      const res = await apply(rex.id).expect(201);
      expect(res.body).toMatchObject({ status: 'PENDING', userId: ana.id });
      const mine = await api().get('/v1/adoptions').set(auth(ana.token)).expect(200);
      expect(mine.body.total).toBe(1);
      expect(mine.body.items[0].animal.name).toBe('Rex');
      // Otra persona no ve la solicitud.
      expect((await api().get('/v1/adoptions').set(auth(luis.token))).body.total).toBe(0);
    });

    it('exige sesión', async () => {
      await api().post('/v1/adoptions').send(answers(rex.id)).expect(401);
      await api().get('/v1/adoptions').expect(401);
    });

    it.each([
      ['sin teléfono válido', { phone: '12' }],
      ['sin aceptar el seguimiento', { agreesToFollowUp: false }],
      ['vivienda de un tipo desconocido', { housingType: 'CASTLE' }],
      ['con 0 personas en casa', { householdSize: 0 }],
      ['con 21 personas en casa', { householdSize: 21 }],
      ['con decimales en las personas', { householdSize: 2.5 }],
      ['con 25 horas solo', { hoursAlonePerDay: 25 }],
      ['con horas negativas', { hoursAlonePerDay: -1 }],
      ['con experiencia muy corta', { experience: 'poca' }],
      ['con motivo muy corto', { motivation: 'quiero' }],
      ['con motivo larguísimo', { motivation: 'x'.repeat(1001) }],
      ['alquilando sin decir si el casero permite', { isOwner: false }],
      ['con otras mascotas sin contarlas', { hasOtherPets: true }],
      ['con otras mascotas en blanco', { hasOtherPets: true, otherPetsDetail: '  ' }],
      ['sin saber si hay patio', { hasYard: 'tal vez' }],
    ])('rechaza una solicitud %s', async (_name, overrides) => {
      await apply(rex.id, ana.token, overrides).expect(400);
      expect(await prisma.adoptionApplication.count()).toBe(0);
    });

    it('rechaza un animal con id inválido y uno que no existe', async () => {
      await apply('no-es-uuid').expect(400);
      await apply('11111111-1111-4111-8111-111111111111').expect(404);
    });

    it('acepta a quien alquila con permiso y a quien tiene otras mascotas', async () => {
      const res = await apply(rex.id, ana.token, {
        isOwner: false,
        landlordAllowsPets: true,
        hasOtherPets: true,
        otherPetsDetail: 'Un gato de 4 años',
      }).expect(201);
      expect(res.body.landlordAllowsPets).toBe(true);
      expect(res.body.otherPetsDetail).toBe('Un gato de 4 años');
    });

    it('descarta respuestas que no aplican', async () => {
      const res = await apply(rex.id, ana.token, {
        isOwner: true,
        landlordAllowsPets: false,
        hasOtherPets: false,
        otherPetsDetail: 'ignorado',
      }).expect(201);
      expect(res.body.landlordAllowsPets).toBeNull();
      expect(res.body.otherPetsDetail).toBeNull();
    });

    it('no se pide adoptar un animal en venta ni uno que no está disponible', async () => {
      await apply(sale.id).expect(404);
      const reserved = await makeAnimal('Luna', { status: 'RESERVED' });
      await apply(reserved.id).expect(409);
      const adopted = await makeAnimal('Toby', { status: 'ADOPTED' });
      await apply(adopted.id).expect(409);
    });

    it('solo una solicitud abierta por animal y hasta 3 en total', async () => {
      await apply(rex.id).expect(201);
      await apply(rex.id).expect(409);
      const [b, c, d] = await Promise.all(['Bia', 'Coco', 'Dana'].map((n) => makeAnimal(n)));
      await apply(b!.id).expect(201);
      await apply(c!.id).expect(201);
      await apply(d!.id).expect(409);
      // Retirar una libera cupo.
      const first = await prisma.adoptionApplication.findFirstOrThrow({
        where: { animalId: rex.id },
      });
      await api().post(`/v1/adoptions/${first.id}/withdraw`).set(auth(ana.token)).expect(201);
      await apply(d!.id).expect(201);
      // Con el cupo lleno otra vez, ni el animal retirado se puede pedir.
      await apply(rex.id).expect(409);
    });

    it('dos solicitudes a la vez del mismo animal: solo una entra', async () => {
      const results = await Promise.all([apply(rex.id), apply(rex.id), apply(rex.id)]);
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(await prisma.adoptionApplication.count()).toBe(1);
    });

    it('varias personas pueden pedir el mismo animal', async () => {
      await apply(rex.id, ana.token).expect(201);
      await apply(rex.id, luis.token).expect(201);
    });
  });

  describe('retirar', () => {
    it('quien la pidió la retira; otra persona no puede', async () => {
      const { body } = await apply(rex.id).expect(201);
      await api().post(`/v1/adoptions/${body.id}/withdraw`).set(auth(luis.token)).expect(404);
      await api().post(`/v1/adoptions/${body.id}/withdraw`).set(auth(ana.token)).expect(201);
      expect(await statusOf(body.id)).toBe('WITHDRAWN');
      await api().post(`/v1/adoptions/${body.id}/withdraw`).set(auth(ana.token)).expect(409);
    });

    it('retirar una aprobada libera al animal', async () => {
      const { body } = await apply(rex.id).expect(201);
      await manage(body.id, 'approve').expect(201);
      expect(await animalStatus(rex.id)).toBe('RESERVED');
      await api().post(`/v1/adoptions/${body.id}/withdraw`).set(auth(ana.token)).expect(201);
      expect(await animalStatus(rex.id)).toBe('AVAILABLE');
    });

    it('id inválido', async () => {
      await api().post('/v1/adoptions/xx/withdraw').set(auth(ana.token)).expect(400);
    });
  });

  describe('evaluación del equipo', () => {
    it('solo el equipo de adopciones accede', async () => {
      const { body } = await apply(rex.id).expect(201);
      const catalog = await loginAs(app, prisma, ['CATALOG_MANAGER']);
      for (const token of [ana.token, catalog.token]) {
        await api().get('/v1/manage/adoptions').set(auth(token)).expect(403);
        await api().get(`/v1/manage/adoptions/${body.id}`).set(auth(token)).expect(403);
        await manage(body.id, 'approve', {}, token).expect(403);
        await manage(body.id, 'reject', { reason: 'No cumple' }, token).expect(403);
        await api().get('/v1/manage/adoption-followups').set(auth(token)).expect(403);
        await api().get('/v1/manage/shelters').set(auth(token)).expect(403);
      }
      await api().get('/v1/manage/adoptions').expect(401);
      // El administrador siempre puede.
      const admin = await loginAs(app, prisma, ['ADMIN']);
      await api().get('/v1/manage/adoptions').set(auth(admin.token)).expect(200);
    });

    it('lista con filtros y muestra los datos de quien pide', async () => {
      const a = (await apply(rex.id, ana.token).expect(201)).body;
      await apply(rex.id, luis.token).expect(201);
      await manage(a.id, 'review').expect(201);
      const all = await api().get('/v1/manage/adoptions').set(auth(staff.token)).expect(200);
      expect(all.body.total).toBe(2);
      expect(all.body.items[0].applicant.email).toBeDefined();
      const inReview = await api()
        .get('/v1/manage/adoptions?status=IN_REVIEW')
        .set(auth(staff.token))
        .expect(200);
      expect(inReview.body.items.map((i: { id: string }) => i.id)).toEqual([a.id]);
      await api().get('/v1/manage/adoptions?status=XX').set(auth(staff.token)).expect(400);
      await api()
        .get('/v1/manage/adoptions/11111111-1111-4111-8111-111111111111')
        .set(auth(staff.token))
        .expect(404);
    });

    it('pasa por evaluación y aprobación, reserva al animal y avisa por correo', async () => {
      const { body } = await apply(rex.id).expect(201);
      await manage(body.id, 'review').expect(201);
      expect(await statusOf(body.id)).toBe('IN_REVIEW');
      await manage(body.id, 'review').expect(409);
      const res = await manage(body.id, 'approve').expect(201);
      expect(res.body).toMatchObject({ status: 'APPROVED', reviewedById: staff.id });
      expect(await animalStatus(rex.id)).toBe('RESERVED');
      const mail = await prisma.emailOutbox.findMany({ where: { kind: 'adoption.approved' } });
      expect(mail).toHaveLength(1);
      expect(mail[0]!.subject).toContain('Rex');
      expect(
        await prisma.auditLog.count({ where: { action: 'adoption.approve' } }),
      ).toBe(1);
    });

    it('se puede aprobar sin pasar por evaluación', async () => {
      const { body } = await apply(rex.id).expect(201);
      await manage(body.id, 'approve').expect(201);
    });

    it('solo una aprobada por animal, aun si las aprueban a la vez', async () => {
      const a = (await apply(rex.id, ana.token).expect(201)).body;
      const b = (await apply(rex.id, luis.token).expect(201)).body;
      const results = await Promise.all([manage(a.id, 'approve'), manage(b.id, 'approve')]);
      expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([201, 409]);
      expect(
        await prisma.adoptionApplication.count({ where: { status: 'APPROVED' } }),
      ).toBe(1);
    });

    it('rechazar exige motivo, lo guarda y avisa', async () => {
      const { body } = await apply(rex.id).expect(201);
      await manage(body.id, 'reject').expect(400);
      await manage(body.id, 'reject', { reason: '  ' }).expect(400);
      await manage(body.id, 'reject', { reason: 'abc' }).expect(400);
      const res = await manage(body.id, 'reject', { reason: 'No hay patio seguro' }).expect(201);
      expect(res.body).toMatchObject({ status: 'REJECTED', reviewNote: 'No hay patio seguro' });
      const mail = await prisma.emailOutbox.findMany({ where: { kind: 'adoption.rejected' } });
      expect(mail).toHaveLength(1);
      expect(mail[0]!.text).toContain('No hay patio seguro');
      // Ya cerrada: no se aprueba ni se vuelve a rechazar ni se entrega.
      await manage(body.id, 'approve').expect(409);
      await manage(body.id, 'reject', { reason: 'otra vez' }).expect(409);
      await manage(body.id, 'complete').expect(409);
      // Y el animal sigue disponible.
      expect(await animalStatus(rex.id)).toBe('AVAILABLE');
    });

    it('rechazar una aprobada libera al animal', async () => {
      const { body } = await apply(rex.id).expect(201);
      await manage(body.id, 'approve').expect(201);
      await manage(body.id, 'reject', { reason: 'No se presentó' }).expect(201);
      expect(await animalStatus(rex.id)).toBe('AVAILABLE');
      // Otra persona ya puede pedirlo y aprobarse.
      const other = (await apply(rex.id, luis.token).expect(201)).body;
      await manage(other.id, 'approve').expect(201);
    });

    it('no se entrega una solicitud que no está aprobada', async () => {
      const { body } = await apply(rex.id).expect(201);
      await manage(body.id, 'complete').expect(409);
      await manage(body.id, 'review').expect(201);
      await manage(body.id, 'complete').expect(409);
    });

    it('nadie gestiona su propia solicitud', async () => {
      const own = await apply(rex.id, staff.token).expect(201);
      await manage(own.body.id, 'approve').expect(403);
      await manage(own.body.id, 'reject', { reason: 'Mi propia solicitud' }).expect(403);
      expect(await animalStatus(rex.id)).toBe('AVAILABLE');
    });

    it('id inexistente o inválido', async () => {
      await manage('11111111-1111-4111-8111-111111111111', 'approve').expect(404);
      await manage('xx', 'approve').expect(400);
    });
  });

  describe('entrega y seguimiento', () => {
    const delivered = async () => {
      const a = (await apply(rex.id, ana.token).expect(201)).body;
      const b = (await apply(rex.id, luis.token).expect(201)).body;
      await manage(a.id, 'approve').expect(201);
      const res = await manage(a.id, 'complete').expect(201);
      return { a: res.body, b };
    };

    it('la entrega deja al animal adoptado y rechaza las demás solicitudes', async () => {
      const { a, b } = await delivered();
      expect(a.status).toBe('COMPLETED');
      expect(a.completedAt).not.toBeNull();
      expect(await animalStatus(rex.id)).toBe('ADOPTED');
      const other = await prisma.adoptionApplication.findUniqueOrThrow({ where: { id: b.id } });
      expect(other.status).toBe('REJECTED');
      expect(other.reviewNote).toContain('ya fue adoptado');
      // Ya no se puede pedir.
      const third = await loginAs(app, prisma, []);
      await apply(rex.id, third.token).expect(409);
      // Ni repetir la entrega.
      await manage(a.id, 'complete').expect(409);
      // El adoptado ya no se lista al público.
      const list = await api().get('/v1/animals?listingType=ADOPTION').expect(200);
      expect(list.body.items).toHaveLength(0);
    });

    it('agenda seguimientos a los 7, 30 y 90 días', async () => {
      const { a } = await delivered();
      const followUps = await prisma.adoptionFollowUp.findMany({
        where: { applicationId: a.id },
        orderBy: { afterDays: 'asc' },
      });
      expect(followUps.map((f) => f.afterDays)).toEqual([7, 30, 90]);
      const days = followUps.map((f) =>
        Math.round((f.dueAt.getTime() - Date.now()) / DAY),
      );
      expect(days).toEqual([7, 30, 90]);
      expect(followUps.every((f) => f.status === 'PENDING')).toBe(true);
    });

    it('quien adoptó reporta cómo va y no se puede reportar dos veces', async () => {
      const { a } = await delivered();
      const mine = await api().get('/v1/adoptions').set(auth(ana.token)).expect(200);
      const followUp = mine.body.items[0].followUps[0];
      expect(followUp.isDue).toBe(false);
      await prisma.adoptionFollowUp.update({
        where: { id: followUp.id },
        data: { dueAt: new Date(Date.now() - DAY) },
      });
      const due = await api().get('/v1/adoptions').set(auth(ana.token)).expect(200);
      expect(due.body.items[0].followUps[0].isDue).toBe(true);
      expect(due.body.items[0].followUps[1].isDue).toBe(false);
      const url = `/v1/adoptions/followups/${followUp.id}/report`;
      await api().post(url).set(auth(ana.token)).send({}).expect(400);
      await api().post(url).set(auth(ana.token)).send({ wellbeing: 'MAL', note: 'x' }).expect(400);
      await api().post(url).set(auth(ana.token)).send({ wellbeing: 'GOOD', note: ' ' }).expect(400);
      // Otra persona no puede reportar el de Ana.
      await api().post(url).set(auth(luis.token)).send({ wellbeing: 'GOOD', note: 'Todo bien' }).expect(404);
      const res = await api()
        .post(url)
        .set(auth(ana.token))
        .send({ wellbeing: 'GOOD', note: 'Come bien y juega mucho' })
        .expect(201);
      expect(res.body).toMatchObject({ status: 'DONE', wellbeing: 'GOOD', reportedById: ana.id });
      expect(res.body.doneAt).not.toBeNull();
      await api().post(url).set(auth(ana.token)).send({ wellbeing: 'GOOD', note: 'otra vez' }).expect(409);
      expect(a.id).toBeDefined();
    });

    it('el equipo ve los vencidos y registra un seguimiento por teléfono', async () => {
      const { a } = await delivered();
      const none = await api()
        .get('/v1/manage/adoption-followups?due=true')
        .set(auth(staff.token))
        .expect(200);
      expect(none.body.total).toBe(0);
      const first = await prisma.adoptionFollowUp.findFirstOrThrow({
        where: { applicationId: a.id, afterDays: 7 },
      });
      await prisma.adoptionFollowUp.update({
        where: { id: first.id },
        data: { dueAt: new Date(Date.now() - DAY) },
      });
      const due = await api()
        .get('/v1/manage/adoption-followups?due=true')
        .set(auth(staff.token))
        .expect(200);
      expect(due.body.items.map((f: { id: string }) => f.id)).toEqual([first.id]);
      expect(due.body.items[0].application.animal.name).toBe('Rex');
      const all = await api().get('/v1/manage/adoption-followups').set(auth(staff.token)).expect(200);
      expect(all.body.total).toBe(3);
      await api().get('/v1/manage/adoption-followups?status=XX').set(auth(staff.token)).expect(400);
      const done = await api()
        .post(`/v1/manage/adoption-followups/${first.id}/complete`)
        .set(auth(staff.token))
        .send({ wellbeing: 'NEEDS_ATTENTION', note: 'Está flaco, se sugirió ir al veterinario' })
        .expect(201);
      expect(done.body).toMatchObject({ status: 'DONE', wellbeing: 'NEEDS_ATTENTION', reportedById: staff.id });
      await api()
        .post(`/v1/manage/adoption-followups/${first.id}/complete`)
        .set(auth(staff.token))
        .send({ wellbeing: 'GOOD', note: 'repetido' })
        .expect(409);
      await api()
        .post('/v1/manage/adoption-followups/11111111-1111-4111-8111-111111111111/complete')
        .set(auth(staff.token))
        .send({ wellbeing: 'GOOD', note: 'x' })
        .expect(404);
      const pending = await api().get('/v1/manage/adoption-followups').set(auth(staff.token)).expect(200);
      expect(pending.body.total).toBe(2);
    });
  });

  describe('refugios aliados', () => {
    const shelter = { name: 'Patitas Caracas', city: 'Caracas', state: 'Distrito Capital' };
    const create = (body: object = shelter, token = staff.token) =>
      api().post('/v1/manage/shelters').set(auth(token)).send(body);

    it('el equipo los crea, edita y desactiva; el público ve solo los activos', async () => {
      const made = await create({ ...shelter, email: 'hola@patitas.test', phone: '0212-5551234' }).expect(201);
      await create().expect(409);
      await create({ ...shelter, name: 'X' }).expect(400);
      await create({ ...shelter, email: 'no-es-correo' }).expect(400);
      await create({ ...shelter, phone: '12' }).expect(400);
      await create({ name: 'Sin ciudad' }).expect(400);
      await create(shelter, ana.token).expect(403);

      const other = await create({ ...shelter, name: 'Huellas Miranda' }).expect(201);
      await api()
        .patch(`/v1/manage/shelters/${other.body.id}`)
        .set(auth(staff.token))
        .send({ name: 'Patitas Caracas' })
        .expect(409);
      await api()
        .patch(`/v1/manage/shelters/${other.body.id}`)
        .set(auth(staff.token))
        .send({})
        .expect(400);
      await api()
        .patch('/v1/manage/shelters/11111111-1111-4111-8111-111111111111')
        .set(auth(staff.token))
        .send({ city: 'Los Teques' })
        .expect(404);
      await api()
        .patch(`/v1/manage/shelters/${other.body.id}`)
        .set(auth(staff.token))
        .send({ city: 'Los Teques', isActive: false })
        .expect(200);

      const pub = await api().get('/v1/shelters').expect(200);
      expect(pub.body.map((s: { id: string }) => s.id)).toEqual([made.body.id]);
      expect(pub.body[0].email).toBeUndefined(); // el contacto no es público
      const all = await api().get('/v1/manage/shelters').set(auth(staff.token)).expect(200);
      expect(all.body).toHaveLength(2);
    });

    it('un animal en adopción puede venir de un refugio y la ficha lo muestra', async () => {
      const made = (await create().expect(201)).body;
      const res = await api()
        .post('/v1/manage/animals')
        .set(auth(staff.token))
        .send({
          name: 'Nina',
          listingType: 'ADOPTION',
          species: 'DOG',
          description: 'Rescatada',
          shelterId: made.id,
        })
        .expect(201);
      expect(res.body.shelter).toEqual({ name: shelter.name, city: shelter.city, state: shelter.state });
      const pub = await api().get(`/v1/animals/${res.body.slug}`).expect(200);
      expect(pub.body.shelter.name).toBe(shelter.name);
      // Quitarle el refugio.
      const cleared = await api()
        .patch(`/v1/manage/animals/${res.body.id}`)
        .set(auth(staff.token))
        .send({ shelterId: null })
        .expect(200);
      expect(cleared.body.shelter).toBeNull();
    });

    it('no se asigna a un animal en venta, ni un refugio inactivo o inexistente', async () => {
      const made = (await create().expect(201)).body;
      const catalog = await loginAs(app, prisma, ['CATALOG_MANAGER']);
      await api()
        .post('/v1/manage/animals')
        .set(auth(catalog.token))
        .send({
          name: 'Kiko',
          listingType: 'SALE',
          species: 'BIRD',
          description: 'Canario',
          priceUsdCents: 2000,
          shelterId: made.id,
        })
        .expect(400);
      await api()
        .patch(`/v1/manage/animals/${sale.id}`)
        .set(auth(catalog.token))
        .send({ shelterId: made.id })
        .expect(400);
      await api()
        .patch(`/v1/manage/animals/${rex.id}`)
        .set(auth(staff.token))
        .send({ shelterId: '11111111-1111-4111-8111-111111111111' })
        .expect(400);
      await api()
        .patch(`/v1/manage/shelters/${made.id}`)
        .set(auth(staff.token))
        .send({ isActive: false })
        .expect(200);
      await api()
        .patch(`/v1/manage/animals/${rex.id}`)
        .set(auth(staff.token))
        .send({ shelterId: made.id })
        .expect(400);
      await api()
        .patch(`/v1/manage/animals/${rex.id}`)
        .set(auth(staff.token))
        .send({ shelterId: 'no-uuid' })
        .expect(400);
    });
  });
});
