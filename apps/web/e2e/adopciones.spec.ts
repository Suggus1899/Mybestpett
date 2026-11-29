import { expect, test, type Page } from '@playwright/test';
import { createAdoptionAnimal, createUser, login, open, ready, retireTestProducts } from './helpers';

// Adopción: la persona pide, el equipo evalúa y entrega, y se agendan seguimientos.

test.afterAll(retireTestProducts);

async function fillForm(page: Page, overrides: { renter?: boolean } = {}) {
  await page.getByLabel('Teléfono de contacto').fill('0412-1234567');
  await page.getByLabel('Dónde vives').selectOption('APARTMENT');
  if (overrides.renter) {
    await expect(page.getByText('¿Tu casero permite tener mascotas?')).toHaveCount(0);
    await page.getByRole('group', { name: '¿La vivienda es propia?' }).getByLabel('No').check();
    await page.getByRole('group', { name: '¿Tu casero permite tener mascotas?' }).getByLabel('Sí').check();
  } else {
    await page.getByRole('group', { name: '¿La vivienda es propia?' }).getByLabel('Sí').check();
  }
  await page.getByRole('group', { name: '¿Tiene patio o jardín?' }).getByLabel('No').check();
  await page.getByLabel('Personas que viven en casa').fill('3');
  await page.getByLabel('Horas al día que estaría solo').fill('4');
  await page.getByRole('group', { name: '¿Tienes otras mascotas?' }).getByLabel('No').check();
  await page.getByLabel('Tu experiencia con animales').fill('Tuve dos perros durante diez años');
  await page.getByLabel(/¿Por qué quieres adoptar/).fill('Quiero darle un hogar a un animal que lo necesita');
  await page.getByLabel(/Acepto que el equipo me contacte/).check();
}

const card = (page: Page, name: string) => page.getByRole('listitem', { name: new RegExp(`para ${name}|adoptar a ${name}`) });

test('la persona pide adoptar, el equipo aprueba y entrega, y se agendan seguimientos', async ({ page, browser }) => {
  const animal = await createAdoptionAnimal();
  await login(page, await createUser());

  await open(page, `/animales/${animal.slug}`);
  await page.getByRole('link', { name: `Quiero adoptar a ${animal.name}` }).click();
  await expect(page.getByRole('heading', { level: 1, name: `Quiero adoptar a ${animal.name}` })).toBeVisible();

  const form = page.getByRole('form', { name: `Solicitud para adoptar a ${animal.name}` });
  // Los campos vacíos no se envían: el navegador lo impide.
  await form.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page).toHaveURL(/\/adoptar$/);
  // La pregunta del casero solo aparece a quien alquila; la de mascotas, a quien tiene.
  await fillForm(page, { renter: true });
  await expect(page.getByLabel('Cuéntanos cuáles')).toHaveCount(0);
  await page.getByRole('group', { name: '¿Tienes otras mascotas?' }).getByLabel('Sí').check();
  await expect(page.getByLabel('Cuéntanos cuáles')).toBeVisible();
  await page.getByLabel('Cuéntanos cuáles').fill('Un gato de 4 años');
  // Un teléfono inválido lo rechaza la API y se conserva lo escrito.
  await page.getByLabel('Teléfono de contacto').fill('12');
  await form.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(form.getByRole('alert')).toContainText('Teléfono inválido');
  await expect(page.getByLabel('Tu experiencia con animales')).toHaveValue('Tuve dos perros durante diez años');
  await page.getByLabel('Teléfono de contacto').fill('0412-1234567');
  await form.getByRole('button', { name: 'Enviar solicitud' }).click();
  await page.waitForURL('**/cuenta/adopciones');

  const mine = card(page, animal.name);
  await expect(mine.getByText('Recibida')).toBeVisible();
  // Una segunda solicitud para el mismo animal se rechaza.
  await open(page, `/animales/${animal.slug}/adoptar`);
  await fillForm(page);
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.getByText('Ya tienes una solicitud abierta')).toBeVisible();

  // El equipo la evalúa, la aprueba y registra la entrega.
  const staff = await browser.newPage();
  await login(staff, await createUser(['ADOPTION_COORDINATOR']), '/admin/adopciones');
  await ready(staff);
  const request = card(staff, animal.name);
  await expect(request).toContainText('Apartamento, alquilada (casero permite mascotas)');
  await expect(request).toContainText('Un gato de 4 años');
  // Cada pestaña es una cola: al cambiar de estado, la solicitud pasa a la siguiente.
  await request.getByRole('button', { name: `Evaluar la solicitud de ${animal.name}` }).click();
  await expect(request).toHaveCount(0);
  await open(staff, '/admin/adopciones?estado=IN_REVIEW');
  await request.getByRole('button', { name: `Aprobar la solicitud de ${animal.name}` }).click();
  await expect(request).toHaveCount(0);
  await open(staff, '/admin/adopciones?estado=APPROVED');
  await expect(request).toContainText('Aprobada');

  await open(page, '/cuenta/adopciones');
  await expect(mine.getByText('Aprobada', { exact: true })).toBeVisible();
  await expect(mine.getByText('quedó reservado para ti')).toBeVisible();
  // Reservado: ya no se puede pedir.
  const res = await page.goto(`/animales/${animal.slug}/adoptar`);
  await ready(page);
  expect(res?.ok()).toBe(true);
  await expect(page.getByRole('heading', { name: 'No encontramos esta página' })).toBeVisible();

  await open(staff, '/admin/adopciones?estado=APPROVED');
  await card(staff, animal.name).getByRole('button', { name: `Registrar entrega la solicitud de ${animal.name}` }).click();
  await expect(card(staff, animal.name)).toHaveCount(0);
  await open(staff, '/admin/adopciones?estado=COMPLETED');
  await expect(card(staff, animal.name)).toContainText('Seguimientos: 0 de 3 hechos');

  await open(page, '/cuenta/adopciones');
  await expect(mine.getByText('Adopción completada')).toBeVisible();
  for (const days of [7, 30, 90]) {
    await expect(mine.getByText(`Seguimiento a los ${days} días`)).toBeVisible();
  }
  await expect(mine.getByText(/Te lo pediremos el/)).toHaveCount(3);
  await expect(mine.getByRole('button', { name: /Retirar solicitud/ })).toHaveCount(0);
  await staff.close();
});

test('el equipo rechaza con motivo y la persona lo ve', async ({ page, browser }) => {
  const animal = await createAdoptionAnimal();
  await login(page, await createUser());
  await open(page, `/animales/${animal.slug}/adoptar`);
  await fillForm(page);
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await page.waitForURL('**/cuenta/adopciones');

  const staff = await browser.newPage();
  await login(staff, await createUser(['ADOPTION_COORDINATOR']), '/admin/adopciones');
  await ready(staff);
  const request = card(staff, animal.name);
  const reason = request.getByLabel('Motivo del rechazo');
  await reason.fill('abc');
  expect(await reason.evaluate((el: HTMLInputElement) => el.validity.tooShort)).toBe(true);
  await reason.fill('No hay un patio seguro para él');
  await request.getByRole('button', { name: `Rechazar la solicitud de ${animal.name}` }).click();
  await expect(request).toHaveCount(0);
  await open(staff, '/admin/adopciones?estado=REJECTED');
  await expect(request).toContainText('Nota: No hay un patio seguro para él');
  await staff.close();

  await open(page, '/cuenta/adopciones');
  const mine = card(page, animal.name);
  await expect(mine.getByText('Rechazada')).toBeVisible();
  await expect(mine.getByText('Motivo: No hay un patio seguro para él')).toBeVisible();
  await expect(mine.getByRole('button', { name: /Retirar solicitud/ })).toHaveCount(0);
});

test('la persona retira su solicitud', async ({ page }) => {
  const animal = await createAdoptionAnimal();
  await login(page, await createUser());
  await open(page, `/animales/${animal.slug}/adoptar`);
  await fillForm(page);
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await page.waitForURL('**/cuenta/adopciones');
  const mine = card(page, animal.name);
  await mine.getByRole('button', { name: `Retirar solicitud de ${animal.name}` }).click();
  await expect(mine.getByText('Retirada')).toBeVisible();
  await expect(mine.getByRole('button', { name: /Retirar solicitud/ })).toHaveCount(0);
});

test('la solicitud pide sesión y el panel pide el rol', async ({ page }) => {
  const animal = await createAdoptionAnimal();
  await page.goto(`/animales/${animal.slug}/adoptar`);
  await page.waitForURL(/\/entrar\?next=/);
  await login(page, await createUser());
  await open(page, '/admin/adopciones');
  await expect(page.getByRole('heading', { name: 'No tienes acceso a esta sección' })).toBeVisible();
  await open(page, '/admin/refugios');
  await expect(page.getByRole('heading', { name: 'No tienes acceso a esta sección' })).toBeVisible();
});

test('el equipo crea y edita refugios', async ({ page }) => {
  await login(page, await createUser(['ADOPTION_COORDINATOR']), '/admin/refugios');
  await ready(page);
  const name = `Patitas ${Date.now()}`;
  const form = page.getByRole('form', { name: 'Nuevo refugio' });
  await form.getByLabel('Nombre').fill(name);
  await form.getByLabel('Ciudad').fill('Caracas');
  await form.getByLabel('Estado').fill('Distrito Capital');
  await form.getByLabel('Correo').fill('no-es-un-correo');
  await form.getByRole('button', { name: 'Crear refugio' }).click();
  // El navegador no deja enviar un correo inválido.
  await expect(page.getByRole('listitem', { name })).toHaveCount(0);
  await form.getByLabel('Correo').fill('hola@patitas.test');
  await form.getByRole('button', { name: 'Crear refugio' }).click();
  await expect(form.getByRole('status')).toHaveText('Refugio creado');
  // Un nombre repetido lo rechaza la API.
  await form.getByRole('button', { name: 'Crear refugio' }).click();
  await expect(form.getByRole('alert')).toContainText('Ya existe un refugio con ese nombre');

  await open(page, '/admin/refugios');
  const item = page.getByRole('listitem', { name });
  await item.getByText(name).click();
  const edit = item.getByRole('form', { name: `Editar ${name}` });
  await edit.getByLabel('Ciudad').fill('Los Teques');
  await edit.getByRole('button', { name: 'Guardar cambios' }).click();
  await expect(edit.getByRole('status')).toHaveText('Refugio actualizado');
  await expect(item).toContainText('Los Teques');
});
