import 'json.dart';
import 'shop.dart';

/// Límites de la API para una suscripción.
const subscriptionMinQuantity = 1;
const subscriptionMaxQuantity = 10;
const subscriptionMinIntervalDays = 7;
const subscriptionMaxIntervalDays = 90;

/// Frecuencias que ofrece la tienda (las mismas de la web).
const subscriptionIntervals = [14, 30, 45, 60];

/// "Cada 2 semanas", "Cada mes"… o "Cada N días" si no es una de las comunes.
String intervalLabel(int days) => switch (days) {
  14 => 'Cada 2 semanas',
  30 => 'Cada mes',
  45 => 'Cada mes y medio',
  60 => 'Cada 2 meses',
  _ => 'Cada $days días',
};

/// Mensaje si la cantidad o la frecuencia no las acepta la API; `null` si sí.
String? validateSubscription({
  required int quantity,
  required int intervalDays,
}) {
  if (quantity < subscriptionMinQuantity) return 'La cantidad mínima es 1';
  if (quantity > subscriptionMaxQuantity) return 'La cantidad máxima es 10';
  if (intervalDays < subscriptionMinIntervalDays) {
    return 'Mínimo cada $subscriptionMinIntervalDays días';
  }
  if (intervalDays > subscriptionMaxIntervalDays) {
    return 'Máximo cada $subscriptionMaxIntervalDays días';
  }
  return null;
}

enum SubscriptionStatus {
  active('ACTIVE', 'Activa'),
  paused('PAUSED', 'En pausa'),
  cancelled('CANCELLED', 'Cancelada');

  const SubscriptionStatus(this.api, this.label);
  final String api;
  final String label;

  static SubscriptionStatus fromApi(String value) => values.firstWhere(
    (s) => s.api == value,
    orElse: () =>
        throw FormatException('Estado de suscripción desconocido: $value'),
  );
}

/// Un pedido que salió de la suscripción (los más recientes).
class SubscriptionOrder {
  const SubscriptionOrder({
    required this.id,
    required this.number,
    required this.status,
    required this.totalUsdCents,
    required this.createdAt,
  });
  factory SubscriptionOrder.fromJson(Json json) => SubscriptionOrder(
    id: json.str('id'),
    number: json.integer('number'),
    status: orderStatusFromApi(json.str('status')),
    totalUsdCents: json.integer('totalUsdCents'),
    createdAt: json.date('createdAt'),
  );
  final String id;
  final int number;
  final OrderStatus status;
  final int totalUsdCents;
  final DateTime createdAt;

  String get code => orderCodeOf(number);
}

class SubscriptionVariant {
  const SubscriptionVariant({
    required this.id,
    required this.name,
    required this.priceUsdCents,
    required this.productName,
    required this.productSlug,
  });
  factory SubscriptionVariant.fromJson(Json json) {
    final product = json.obj('product');
    return SubscriptionVariant(
      id: json.str('id'),
      name: json.str('name'),
      priceUsdCents: json.integer('priceUsdCents'),
      productName: product.str('name'),
      productSlug: product.str('slug'),
    );
  }
  final String id;
  final String name;
  final int priceUsdCents;
  final String productName;
  final String productSlug;
}

class SubscriptionAddress {
  const SubscriptionAddress({
    required this.id,
    required this.recipientName,
    required this.line1,
    required this.city,
    required this.state,
  });
  factory SubscriptionAddress.fromJson(Json json) => SubscriptionAddress(
    id: json.str('id'),
    recipientName: json.str('recipientName'),
    line1: json.str('line1'),
    city: json.str('city'),
    state: json.str('state'),
  );
  final String id;
  final String recipientName;
  final String line1;
  final String city;
  final String state;
}

class Subscription {
  const Subscription({
    required this.id,
    required this.quantity,
    required this.intervalDays,
    required this.status,
    required this.nextRunAt,
    required this.failures,
    required this.lastError,
    required this.variant,
    required this.address,
    required this.shippingZoneName,
    required this.paymentMethodName,
    required this.orders,
  });
  factory Subscription.fromJson(Json json) => Subscription(
    id: json.str('id'),
    quantity: json.integer('quantity'),
    intervalDays: json.integer('intervalDays'),
    status: SubscriptionStatus.fromApi(json.str('status')),
    nextRunAt: json.date('nextRunAt'),
    failures: json.integer('failures'),
    lastError: json.strOrNull('lastError'),
    variant: SubscriptionVariant.fromJson(json.obj('variant')),
    address: json.objOrNull('address') == null
        ? null
        : SubscriptionAddress.fromJson(json.obj('address')),
    shippingZoneName: json.obj('shippingZone').str('name'),
    paymentMethodName: json.obj('paymentMethod').str('name'),
    orders: asList(json['orders'], SubscriptionOrder.fromJson),
  );
  final String id;
  final int quantity;
  final int intervalDays;
  final SubscriptionStatus status;
  final DateTime nextRunAt;
  final int failures;

  /// Por qué la pausó el sistema (si falló 3 veces seguidas).
  final String? lastError;
  final SubscriptionVariant variant;

  /// `null` si borraste la dirección a la que enviaba.
  final SubscriptionAddress? address;
  final String shippingZoneName;
  final String paymentMethodName;
  final List<SubscriptionOrder> orders;

  /// Lo que costarían hoy las unidades de una entrega (sin envío).
  int get todayUsdCents => variant.priceUsdCents * quantity;
}
