import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';

import '../support/fake_backend.dart';
import '../support/harness.dart';

const ana = 'ana@petbf.com';
const productPath = '/productos/alimento-seco-adulto';
const newPath = '/cuenta/suscripciones/nueva';

Json lastBody(FakeBackend b, String method, String path) =>
    jsonDecode(b.called(method, path).last.body) as Json;

http.Response failure(int status, String message) => http.Response(
  jsonEncode({'statusCode': status, 'message': message}),
  status,
  headers: {'content-type': 'application/json'},
);

Future<void> scrollToTop(TestApp app) async {
  await app.tester.drag(verticalScrollable, const Offset(0, 3000));
  await app.settle();
}

FakeBackend subscribable() {
  final backend = FakeBackend();
  backend.productOfVariant('v-1kg')!['subscribable'] = true;
  return backend;
}

void main() {
  group('ficha del producto', () {
    testWidgets('un producto suscribible ofrece recibirlo cada cierto tiempo', (
      tester,
    ) async {
      await startApp(tester, backend: subscribable(), location: productPath);
      expect(find.text('Recibirlo cada cierto tiempo'), findsOneWidget);
    });

    testWidgets('uno que no lo es, no', (tester) async {
      await startApp(tester, location: productPath);
      expect(find.text('Recibirlo cada cierto tiempo'), findsNothing);
    });

    testWidgets('agotado no ofrece la entrega recurrente', (tester) async {
      final backend = FakeBackend();
      backend.productOfVariant('v-arena')!['subscribable'] = true;
      await startApp(
        tester,
        backend: backend,
        location: '/productos/arena-aglomerante',
      );
      expect(find.text('Agotado'), findsWidgets);
      expect(find.text('Recibirlo cada cierto tiempo'), findsNothing);
    });

    testWidgets('lleva la presentación elegida', (tester) async {
      final backend = subscribable()..addAddress(ana);
      final app = await startApp(
        tester,
        backend: backend,
        signedInAs: ana,
        location: productPath,
      );
      await tapText(app, '3 kg · \$24,90');
      await tapText(app, 'Recibirlo cada cierto tiempo');
      expect(app.router.state.uri.path, newPath);
      expect(app.router.state.uri.queryParameters, {
        'producto': 'alimento-seco-adulto',
        'presentacion': 'v-3kg',
      });
      expect(find.text('Recibir Alimento seco adulto 3 kg'), findsOneWidget);
    });

    testWidgets('sin sesión pide entrar y vuelve a la suscripción', (
      tester,
    ) async {
      final app = await startApp(
        tester,
        backend: subscribable(),
        location: productPath,
      );
      await tapText(app, 'Recibirlo cada cierto tiempo');
      expect(app.router.state.uri.path, '/entrar');
      final next = app.router.state.uri.queryParameters['next']!;
      expect(next, startsWith(newPath));
      expect(next, contains('presentacion=v-1kg'));
    });
  });

  group('nueva suscripción', () {
    Future<TestApp> open(
      WidgetTester tester,
      FakeBackend backend, {
      String variant = 'v-1kg',
      String slug = 'alimento-seco-adulto',
    }) {
      backend.addAddress(ana);
      return startApp(
        tester,
        backend: backend,
        signedInAs: ana,
        location: '$newPath?producto=$slug&presentacion=$variant',
      );
    }

    Future<void> confirm(TestApp app) async {
      await tapText(app, 'Confirmar suscripción');
    }

    testWidgets('un producto que no es suscribible no se puede', (
      tester,
    ) async {
      await open(tester, FakeBackend());
      expect(find.text('No se ofrece con entrega recurrente'), findsOneWidget);
      expect(
        find.text('Este producto no se puede recibir cada cierto tiempo.'),
        findsOneWidget,
      );
      expect(find.text('Confirmar suscripción'), findsNothing);
    });

    testWidgets('una presentación que no existe, tampoco', (tester) async {
      await open(tester, subscribable(), variant: 'v-fantasma');
      expect(find.text('No se ofrece con entrega recurrente'), findsOneWidget);
    });

    testWidgets('una presentación agotada lo dice', (tester) async {
      final backend = FakeBackend();
      backend.productOfVariant('v-arena')!['subscribable'] = true;
      await open(
        tester,
        backend,
        variant: 'v-arena',
        slug: 'arena-aglomerante',
      );
      expect(
        find.text('Esta presentación está agotada ahora mismo.'),
        findsOneWidget,
      );
    });

    testWidgets('un producto que no existe lo dice', (tester) async {
      await open(tester, subscribable(), slug: 'no-existe');
      expect(find.text('Confirmar suscripción'), findsNothing);
      expect(find.text('No lo encontramos'), findsOneWidget);
    });

    testWidgets('si falla la carga, se puede reintentar', (tester) async {
      final backend = subscribable();
      backend.overrides['GET /products/alimento-seco-adulto'] = (_) =>
          failure(500, 'Falló el servidor');
      final app = await open(tester, backend);
      expect(find.text('No se pudo cargar'), findsOneWidget);
      backend.overrides.clear();
      await tapText(app, 'Reintentar');
      await scrollTo(app.tester, find.text('Confirmar suscripción'));
      expect(find.text('Confirmar suscripción'), findsOneWidget);
    });

    testWidgets('sin direcciones pide crear una primero', (tester) async {
      final app = await startApp(
        tester,
        backend: subscribable(),
        signedInAs: ana,
        location: '$newPath?producto=alimento-seco-adulto&presentacion=v-1kg',
      );
      expect(find.text('¿A dónde te lo enviamos?'), findsOneWidget);
      expect(find.text('Guardar y continuar'), findsOneWidget);
      expect(app.backend.called('POST', '/subscriptions'), isEmpty);
    });

    testWidgets('sin sesión pide entrar y vuelve', (tester) async {
      final app = await startApp(
        tester,
        backend: subscribable(),
        location: '$newPath?producto=alimento-seco-adulto&presentacion=v-1kg',
      );
      expect(app.router.state.uri.path, '/entrar');
    });

    testWidgets('muestra el precio de hoy y valores por defecto', (
      tester,
    ) async {
      await open(tester, subscribable());
      expect(find.text('Recibir Alimento seco adulto 1 kg'), findsOneWidget);
      expect(find.textContaining('Precio de hoy: \$10,90'), findsOneWidget);
      expect(find.text('Cada mes'), findsOneWidget);
      expect(find.text('Delivery Caracas'), findsOneWidget);
      expect(find.text('Pago Móvil'), findsOneWidget);
      expect(find.textContaining('hasta 24 horas'), findsOneWidget);
    });

    testWidgets('las unidades van de 1 a 10 y cambian el precio', (
      tester,
    ) async {
      final app = await open(tester, subscribable());
      IconButton button(IconData icon) =>
          app.tester.widget<IconButton>(find.widgetWithIcon(IconButton, icon));
      expect(button(Icons.remove).onPressed, isNull);
      for (var i = 0; i < 12; i++) {
        if (button(Icons.add).onPressed == null) break;
        await app.tester.tap(find.widgetWithIcon(IconButton, Icons.add));
        await app.tester.pump();
      }
      await app.settle();
      expect(find.text('10'), findsOneWidget);
      expect(button(Icons.add).onPressed, isNull);
      expect(find.textContaining('Precio de hoy: \$109,00'), findsOneWidget);
    });

    testWidgets('confirmar crea la suscripción y su primer pedido', (
      tester,
    ) async {
      final backend = subscribable();
      final app = await open(tester, backend);
      await app.tester.tap(find.byTooltip('Añadir uno'));
      await app.settle();
      await pickOption(app, 'Frecuencia', 'Cada 2 semanas');
      await confirm(app);
      expect(lastBody(backend, 'POST', '/subscriptions'), {
        'variantId': 'v-1kg',
        'quantity': 2,
        'intervalDays': 14,
        'addressId': 'ad-1',
        'shippingZoneId': 'z-caracas',
        'paymentMethodId': 'm-pm',
      });
      expect(app.router.state.uri.path, '/cuenta/suscripciones');
      expect(
        find.text(
          'Listo: creamos tu primer pedido. Tienes 24 horas para pagarlo.',
        ),
        findsOneWidget,
      );
      // La lista ya muestra la nueva suscripción con su primer pedido.
      expect(
        find.textContaining('Alimento seco adulto (1 kg)'),
        findsOneWidget,
      );
      expect(find.textContaining('2 unidades cada 2 semanas'), findsOneWidget);
      expect(find.textContaining('Pedido PB-000001'), findsOneWidget);
      // El pedido existe y gastó stock; el carrito no se tocó.
      expect(backend.orders, hasLength(1));
      expect(backend.orders.single['subscriptionId'], 'sub-1');
      expect(backend.variantById('v-1kg')!['stock'], 8);
    });

    testWidgets('cambiar dirección, envío y método se manda tal cual', (
      tester,
    ) async {
      final backend = subscribable();
      backend.addAddress(ana); // ad-1, Distrito Capital
      backend.addAddress(ana, state: 'Zulia'); // ad-2
      final app = await startApp(
        tester,
        backend: backend,
        signedInAs: ana,
        location: '$newPath?producto=alimento-seco-adulto&presentacion=v-1kg',
      );
      expect(find.text('Delivery Caracas'), findsOneWidget);
      expect(find.text('Encomienda nacional'), findsNothing);
      await app.tester.tap(find.text('Ana Pérez').last);
      await app.settle();
      expect(find.text('Encomienda nacional'), findsOneWidget);
      expect(find.text('Delivery Caracas'), findsNothing);
      await tapText(app, 'Zelle');
      await confirm(app);
      expect(lastBody(backend, 'POST', '/subscriptions'), {
        'variantId': 'v-1kg',
        'quantity': 1,
        'intervalDays': 30,
        'addressId': 'ad-2',
        'shippingZoneId': 'z-nacional',
        'paymentMethodId': 'm-zelle',
      });
    });

    testWidgets('solo ofrece las zonas que llegan al estado de la dirección', (
      tester,
    ) async {
      final backend = subscribable();
      backend.addresses[ana] = [];
      backend.addAddress(ana, state: 'Zulia');
      final app = await startApp(
        tester,
        backend: backend,
        signedInAs: ana,
        location: '$newPath?producto=alimento-seco-adulto&presentacion=v-1kg',
      );
      expect(find.text('Encomienda nacional'), findsOneWidget);
      expect(find.text('Delivery Caracas'), findsNothing);
      await confirm(app);
      expect(
        lastBody(backend, 'POST', '/subscriptions')['shippingZoneId'],
        'z-nacional',
      );
    });

    testWidgets('si no enviamos a ese estado, avisa y no deja confirmar', (
      tester,
    ) async {
      final backend = subscribable();
      backend.addAddress(ana, state: 'Amazonas');
      final app = await startApp(
        tester,
        backend: backend,
        signedInAs: ana,
        location: '$newPath?producto=alimento-seco-adulto&presentacion=v-1kg',
      );
      expect(find.textContaining('Todavía no enviamos a Amazonas'), findsOne);
      await scrollTo(app.tester, find.text('Confirmar suscripción'));
      final button = app.tester.widget<FilledButton>(
        find.widgetWithText(FilledButton, 'Confirmar suscripción'),
      );
      expect(button.onPressed, isNull);
    });

    testWidgets('ya tener esa suscripción se explica y no se duplica', (
      tester,
    ) async {
      final backend = subscribable();
      backend.seedSubscription(ana);
      final app = await open(tester, backend);
      await confirm(app);
      expect(app.router.state.uri.path, newPath);
      await scrollToTop(app);
      expect(
        find.text(
          'Ya tienes una suscripción de este producto: cámbiala o cancélala primero',
        ),
        findsOneWidget,
      );
      expect(backend.subscriptions, hasLength(1));
      // Se puede corregir y reintentar: el botón vuelve a estar disponible.
      await scrollTo(app.tester, find.text('Confirmar suscripción'));
      expect(find.text('Confirmar suscripción'), findsOneWidget);
    });

    testWidgets('el rechazo de la API se muestra tal cual', (tester) async {
      final backend = subscribable();
      backend.overrides['POST /subscriptions'] = (_) =>
          failure(409, 'Solo hay 1 disponibles de Alimento seco adulto');
      final app = await open(tester, backend);
      await confirm(app);
      await scrollToTop(app);
      expect(
        find.text('Solo hay 1 disponibles de Alimento seco adulto'),
        findsOneWidget,
      );
      expect(app.router.state.uri.path, newPath);
    });

    testWidgets('sin conexión muestra el aviso genérico', (tester) async {
      final backend = subscribable();
      final app = await open(tester, backend);
      backend.offline = true;
      await confirm(app);
      expect(app.router.state.uri.path, newPath);
      await scrollToTop(app);
      expect(find.textContaining('conexión'), findsOneWidget);
    });

    testWidgets('no se envía dos veces al tocar rápido', (tester) async {
      final backend = subscribable();
      final app = await open(tester, backend);
      await scrollTo(app.tester, find.text('Confirmar suscripción'));
      await app.tester.tap(find.text('Confirmar suscripción'));
      await app.tester.tap(find.text('Confirmar suscripción'));
      await app.settle();
      expect(backend.called('POST', '/subscriptions'), hasLength(1));
    });
  });

  group('mis suscripciones', () {
    Future<TestApp> open(WidgetTester tester, FakeBackend backend) => startApp(
      tester,
      backend: backend,
      signedInAs: ana,
      location: '/cuenta/suscripciones',
    );

    testWidgets('sin sesión pide entrar y vuelve', (tester) async {
      final app = await startApp(tester, location: '/cuenta/suscripciones');
      expect(app.router.state.uri.path, '/entrar');
      expect(
        app.router.state.uri.queryParameters['next'],
        '/cuenta/suscripciones',
      );
    });

    testWidgets('sin suscripciones invita a buscar el botón', (tester) async {
      await open(tester, FakeBackend());
      expect(find.text('Todavía no tienes suscripciones'), findsOneWidget);
      expect(find.text('Ver productos'), findsOneWidget);
    });

    testWidgets('el error de carga se puede reintentar', (tester) async {
      final backend = FakeBackend();
      backend.overrides['GET /subscriptions'] = (_) =>
          failure(500, 'Falló el servidor');
      final app = await open(tester, backend);
      expect(find.text('Reintentar'), findsOneWidget);
      backend.overrides.clear();
      await tapText(app, 'Reintentar');
      expect(find.text('Todavía no tienes suscripciones'), findsOneWidget);
    });

    testWidgets('una activa muestra lo que llega, a dónde y sus pedidos', (
      tester,
    ) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana, quantity: 2, intervalDays: 30);
      await open(tester, backend);
      expect(find.text('Alimento seco adulto (1 kg) '), findsNothing);
      expect(
        find.textContaining('Alimento seco adulto (1 kg)'),
        findsOneWidget,
      );
      expect(find.text('Activa'), findsOneWidget);
      // 2 × 10,90 $
      expect(
        find.textContaining('2 unidades cada mes · precio de hoy \$21,80'),
        findsOneWidget,
      );
      expect(find.textContaining('Próximo pedido:'), findsOneWidget);
      expect(
        find.textContaining(
          'Envío a Ana Pérez, Av. Principal, edificio 1, Caracas · Delivery Caracas · paga con Pago Móvil',
        ),
        findsOneWidget,
      );
      expect(find.textContaining('Pedido PB-000001'), findsOneWidget);
      expect(find.textContaining('Esperando el pago'), findsOneWidget);
      expect(find.text('Pausar'), findsOneWidget);
      expect(find.text('Reanudar'), findsNothing);
    });

    testWidgets('una sola unidad va en singular', (tester) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana, quantity: 1, intervalDays: 14);
      await open(tester, backend);
      expect(find.textContaining('1 unidad cada 2 semanas'), findsOneWidget);
    });

    testWidgets('un pedido de la suscripción abre el pedido', (tester) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana);
      final app = await open(tester, backend);
      await app.tester.tap(find.textContaining('Pedido PB-000001'));
      await app.settle();
      expect(app.router.state.uri.path, '/pedidos/o-1');
    });

    testWidgets('el nombre abre el producto', (tester) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana);
      final app = await open(tester, backend);
      await app.tester.tap(find.textContaining('Alimento seco adulto (1 kg)'));
      await app.settle();
      expect(app.router.state.uri.path, productPath);
    });

    testWidgets('en pausa por fallos muestra el motivo y se puede reanudar', (
      tester,
    ) async {
      final backend = FakeBackend();
      backend.seedSubscription(
        ana,
        status: 'PAUSED',
        lastError: 'Solo hay 0 disponibles',
      );
      await open(tester, backend);
      expect(find.text('En pausa'), findsOneWidget);
      expect(
        find.text(
          'La pausamos porque no pudimos crear el pedido: Solo hay 0 disponibles',
        ),
        findsOneWidget,
      );
      expect(find.textContaining('Próximo pedido:'), findsNothing);
      expect(find.text('Reanudar'), findsOneWidget);
      expect(find.text('Pausar'), findsNothing);
    });

    testWidgets('sin dirección lo avisa', (tester) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana);
      backend.addresses[ana] = []; // la borró
      await open(tester, backend);
      expect(
        find.text('Esta suscripción se quedó sin dirección de envío.'),
        findsOneWidget,
      );
    });

    testWidgets('pausar y reanudar cambian el estado', (tester) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana);
      final app = await open(tester, backend);
      await tapText(app, 'Pausar');
      expect(
        backend.called('POST', '/subscriptions/sub-1/pause'),
        hasLength(1),
      );
      expect(find.text('Pausaste la suscripción.'), findsOneWidget);
      expect(find.text('En pausa'), findsOneWidget);
      expect(find.textContaining('Próximo pedido:'), findsNothing);
      await tapText(app, 'Reanudar');
      expect(
        backend.called('POST', '/subscriptions/sub-1/resume'),
        hasLength(1),
      );
      expect(find.text('Activa'), findsOneWidget);
      expect(find.textContaining('Próximo pedido:'), findsOneWidget);
    });

    testWidgets('cancelar pide confirmación y la quita de la lista', (
      tester,
    ) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana);
      final app = await open(tester, backend);
      await tapText(app, 'Cancelar suscripción');
      expect(find.text('¿Cancelar esta suscripción?'), findsOneWidget);
      await tapText(app, 'No, volver');
      expect(backend.called('POST', '/subscriptions/sub-1/cancel'), isEmpty);
      expect(find.text('Activa'), findsOneWidget);

      await tapText(app, 'Cancelar suscripción');
      await tapText(app, 'Sí, cancelar');
      expect(
        backend.called('POST', '/subscriptions/sub-1/cancel'),
        hasLength(1),
      );
      expect(find.text('Cancelaste la suscripción.'), findsOneWidget);
      expect(find.text('Todavía no tienes suscripciones'), findsOneWidget);
    });

    testWidgets('si ya estaba cancelada, avisa y recarga', (tester) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana);
      final app = await open(tester, backend);
      // Mientras tanto la cancelaron desde la web.
      backend.subscriptions.single['status'] = 'CANCELLED';
      await tapText(app, 'Pausar');
      expect(find.text('Esta suscripción ya está cancelada'), findsOneWidget);
      await app.settle();
      expect(find.text('Todavía no tienes suscripciones'), findsOneWidget);
    });

    testWidgets('si cambió de estado, avisa y muestra el real', (tester) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana);
      final app = await open(tester, backend);
      // El sistema la pausó mientras mirabas.
      backend.subscriptions.single['status'] = 'PAUSED';
      await tapText(app, 'Pausar');
      expect(
        find.text(
          'La suscripción cambió de estado; recarga e inténtalo de nuevo',
        ),
        findsOneWidget,
      );
      await app.settle();
      expect(find.text('En pausa'), findsOneWidget);
      expect(find.text('Reanudar'), findsOneWidget);
    });

    testWidgets('cambiar unidades y frecuencia manda solo valores válidos', (
      tester,
    ) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana, quantity: 1, intervalDays: 30);
      final app = await open(tester, backend);
      await tapText(app, 'Cambiar');
      expect(find.text('Cambiar suscripción'), findsOneWidget);
      // Sin cambios no se puede guardar.
      FilledButton save() => app.tester.widget<FilledButton>(
        find.widgetWithText(FilledButton, 'Guardar cambios'),
      );
      expect(save().onPressed, isNull);
      await app.tester.tap(find.byTooltip('Añadir uno'));
      await app.tester.pump();
      await app.tester.tap(find.byTooltip('Añadir uno'));
      await app.settle();
      await pickOption(app, 'Frecuencia', 'Cada 2 meses');
      expect(save().onPressed, isNotNull);
      await app.tester.tap(
        find.widgetWithText(FilledButton, 'Guardar cambios'),
      );
      await app.settle();
      expect(lastBody(backend, 'PATCH', '/subscriptions/sub-1'), {
        'quantity': 3,
        'intervalDays': 60,
      });
      expect(find.text('Guardamos los cambios.'), findsOneWidget);
      expect(find.textContaining('3 unidades cada 2 meses'), findsOneWidget);
      expect(find.textContaining('precio de hoy \$32,70'), findsOneWidget);
    });

    testWidgets('una frecuencia fuera de la lista se conserva al editar', (
      tester,
    ) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana, intervalDays: 20);
      final app = await open(tester, backend);
      expect(find.textContaining('1 unidad cada 20 días'), findsOneWidget);
      await tapText(app, 'Cambiar');
      expect(find.text('Cada 20 días'), findsOneWidget);
    });

    testWidgets('un rechazo al guardar se muestra y deja todo como estaba', (
      tester,
    ) async {
      final backend = FakeBackend();
      backend.seedSubscription(ana);
      backend.overrides['PATCH /subscriptions/sub-1'] = (_) =>
          failure(400, 'Zona de envío no disponible');
      final app = await open(tester, backend);
      await tapText(app, 'Cambiar');
      await app.tester.tap(find.byTooltip('Añadir uno'));
      await app.settle();
      await app.tester.tap(
        find.widgetWithText(FilledButton, 'Guardar cambios'),
      );
      await app.settle();
      expect(find.text('Zona de envío no disponible'), findsOneWidget);
      expect(find.textContaining('1 unidad cada mes'), findsOneWidget);
    });

    testWidgets('con más de una página, "Ver más" trae las siguientes', (
      tester,
    ) async {
      final backend = FakeBackend();
      for (var i = 0; i < 2; i++) {
        backend.seedSubscription(ana, variantId: i == 0 ? 'v-1kg' : 'v-3kg');
      }
      // Cortamos la página a una para no crear 21 suscripciones.
      backend.overrides['GET /subscriptions'] = (r) {
        final page = int.parse(r.url.queryParameters['page'] ?? '1');
        final all = backend.subscriptions.reversed.toList();
        return http.Response(
          jsonEncode({
            'items': [
              for (final s in all.skip(page - 1).take(1))
                backend.presentSubscriptionForTest(s),
            ],
            'total': all.length,
            'page': page,
            'pageSize': 1,
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      };
      final app = await open(tester, backend);
      expect(find.textContaining('(3 kg)'), findsOneWidget);
      expect(find.textContaining('(1 kg)'), findsNothing);
      await tapText(app, 'Ver más');
      expect(find.textContaining('(1 kg)'), findsOneWidget);
      expect(find.text('Ver más'), findsNothing);
    });

    testWidgets('la cuenta enlaza a las suscripciones', (tester) async {
      final app = await startApp(tester, signedInAs: ana, location: '/cuenta');
      await tapText(app, 'Mis suscripciones');
      expect(app.router.state.uri.path, '/cuenta/suscripciones');
    });
  });
}
