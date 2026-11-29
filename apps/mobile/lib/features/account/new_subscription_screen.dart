import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/format.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../models/catalog.dart';
import '../../models/shop.dart';
import '../../models/subscriptions.dart';
import '../../widgets/common.dart';
import 'address_form.dart';
import 'auth_screens.dart';
import 'addresses_screen.dart';

/// Elegir cada cuánto llega, a dónde y cómo se paga. El primer pedido se crea
/// al confirmar y se paga como cualquier otro.
class NewSubscriptionScreen extends ConsumerWidget {
  const NewSubscriptionScreen({
    super.key,
    required this.slug,
    required this.variantId,
  });
  final String slug;
  final String variantId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final product = ref.watch(productProvider(slug));
    final addresses = ref.watch(addressesProvider);
    final zones = ref.watch(shippingZonesProvider);
    final methods = ref.watch(paymentMethodsProvider);

    final error = [
      product,
      addresses,
      zones,
      methods,
    ].where((a) => a.hasError && !a.hasValue).firstOrNull?.error;

    Widget body;
    if (error != null) {
      body = ErrorView(
        error: error,
        onRetry: () {
          ref.invalidate(productProvider(slug));
          ref.invalidate(addressesProvider);
          ref.invalidate(shippingZonesProvider);
          ref.invalidate(paymentMethodsProvider);
        },
      );
    } else if (!product.hasValue ||
        !addresses.hasValue ||
        !zones.hasValue ||
        !methods.hasValue) {
      body = const LoadingView();
    } else {
      final p = product.requireValue;
      final variant = p.variants.where((v) => v.id == variantId).firstOrNull;
      if (!p.subscribable || variant == null || !variant.inStock) {
        body = EmptyView(
          icon: Icons.autorenew,
          title: 'No se ofrece con entrega recurrente',
          message: variant != null && !variant.inStock
              ? 'Esta presentación está agotada ahora mismo.'
              : 'Este producto no se puede recibir cada cierto tiempo.',
          action: FilledButton(
            onPressed: () => context.go('/productos/${p.slug}'),
            child: const Text('Volver al producto'),
          ),
        );
      } else if (addresses.requireValue.isEmpty) {
        body = ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text(
              '¿A dónde te lo enviamos?',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 16),
            const AddressForm(submitLabel: 'Guardar y continuar'),
          ],
        );
      } else {
        body = NewSubscriptionForm(
          product: p,
          variant: variant,
          addresses: addresses.requireValue,
          zones: zones.requireValue,
          methods: methods.requireValue,
        );
      }
    }
    return Scaffold(
      appBar: AppBar(title: const Text('Nueva suscripción')),
      body: body,
    );
  }
}

class NewSubscriptionForm extends ConsumerStatefulWidget {
  const NewSubscriptionForm({
    super.key,
    required this.product,
    required this.variant,
    required this.addresses,
    required this.zones,
    required this.methods,
  });
  final ProductDetail product;
  final Variant variant;
  final List<Address> addresses;
  final List<ShippingZone> zones;
  final List<PaymentMethod> methods;

  @override
  ConsumerState<NewSubscriptionForm> createState() =>
      _NewSubscriptionFormState();
}

class _NewSubscriptionFormState extends ConsumerState<NewSubscriptionForm> {
  int _quantity = 1;
  int _days = 30;
  String? _addressId;
  String? _zoneId;
  String? _methodId;
  bool _sending = false;
  String? _error;

  Address get _address =>
      widget.addresses.where((a) => a.id == _addressId).firstOrNull ??
      widget.addresses.firstWhere(
        (a) => a.isDefault,
        orElse: () => widget.addresses.first,
      );

  List<ShippingZone> get _zones =>
      widget.zones.where((z) => z.states.contains(_address.state)).toList();

  ShippingZone? get _zone =>
      _zones.where((z) => z.id == _zoneId).firstOrNull ?? _zones.firstOrNull;

  PaymentMethod? get _method =>
      widget.methods.where((m) => m.id == _methodId).firstOrNull ??
      widget.methods.firstOrNull;

  Future<void> _submit() async {
    final zone = _zone;
    final method = _method;
    if (zone == null || method == null || _sending) return;
    final problem = validateSubscription(
      quantity: _quantity,
      intervalDays: _days,
    );
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    setState(() {
      _error = null;
      _sending = true;
    });
    try {
      await ref
          .read(apiProvider)
          .createSubscription(
            variantId: widget.variant.id,
            quantity: _quantity,
            intervalDays: _days,
            addressId: _address.id,
            shippingZoneId: zone.id,
            paymentMethodId: method.id,
          );
      // Se creó también el primer pedido y se gastó stock.
      ref.invalidate(subscriptionsProvider);
      ref.invalidate(ordersProvider);
      ref.invalidate(productProvider(widget.product.slug));
      if (!mounted) return;
      showMessage(
        context,
        'Listo: creamos tu primer pedido. Tienes 24 horas para pagarlo.',
      );
      context.pushReplacement('/cuenta/suscripciones');
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final p = widget.product;
    final v = widget.variant;
    final address = _address;
    final zone = _zone;
    final method = _method;
    return ListView(
      padding: const EdgeInsets.all(20),
      children: [
        if (_error != null) ...[
          FormErrorBanner(_error!),
          const SizedBox(height: 16),
        ],
        Text('Recibir ${p.name} ${v.name}', style: text.titleLarge),
        const SizedBox(height: 4),
        Text(
          'Precio de hoy: ${formatUsd(v.priceUsdCents * _quantity)} por entrega, más el envío.',
          style: const TextStyle(color: PetbfColors.slate),
        ),
        const SizedBox(height: 16),
        Row(
          children: [
            const Expanded(child: Text('Unidades por entrega')),
            QuantityStepper(
              value: _quantity,
              max: subscriptionMaxQuantity,
              label: 'Unidades por entrega',
              onChanged: (q) => setState(() => _quantity = q),
            ),
          ],
        ),
        const SizedBox(height: 16),
        DropdownButtonFormField<int>(
          initialValue: _days,
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Frecuencia'),
          items: [
            for (final d in subscriptionIntervals)
              DropdownMenuItem(value: d, child: Text(intervalLabel(d))),
          ],
          onChanged: (d) => setState(() => _days = d ?? _days),
        ),
        const SizedBox(height: 20),
        Text('Dirección de envío', style: text.titleMedium),
        const SizedBox(height: 8),
        RadioGroup<String>(
          groupValue: address.id,
          onChanged: (id) => setState(() {
            _addressId = id;
            _zoneId = null; // la zona depende del estado de la dirección
          }),
          child: Column(
            children: [
              for (final a in widget.addresses)
                RadioListTile<String>(
                  value: a.id,
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    a.recipientName,
                    style: const TextStyle(fontWeight: FontWeight.w700),
                  ),
                  subtitle: Text('${a.summary}\n${a.phone}'),
                  isThreeLine: true,
                ),
            ],
          ),
        ),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: widget.addresses.length >= 10
                ? null
                : () async {
                    final saved = await showAddressSheet(context);
                    if (saved != null && mounted) {
                      setState(() {
                        _addressId = saved.id;
                        _zoneId = null;
                      });
                    }
                  },
            icon: const Icon(Icons.add),
            label: const Text('Añadir otra dirección'),
          ),
        ),
        const SizedBox(height: 16),
        Text('Envío', style: text.titleMedium),
        const SizedBox(height: 8),
        if (_zones.isEmpty)
          Panel(
            color: PetbfColors.dangerSoft,
            child: Text(
              'Todavía no enviamos a ${address.state}. Elige otra dirección o escríbenos.',
              style: const TextStyle(color: PetbfColors.danger),
            ),
          )
        else
          RadioGroup<String>(
            groupValue: zone?.id,
            onChanged: (id) => setState(() => _zoneId = id),
            child: Column(
              children: [
                for (final z in _zones)
                  RadioListTile<String>(
                    value: z.id,
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      z.name,
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                    subtitle: Text(
                      '${z.carrier} · ${z.costFor(v.priceUsdCents * _quantity) == 0 ? 'Gratis' : formatUsd(z.priceUsdCents)}',
                    ),
                  ),
              ],
            ),
          ),
        const SizedBox(height: 16),
        Text('Método de pago', style: text.titleMedium),
        const SizedBox(height: 8),
        if (widget.methods.isEmpty)
          const Text('No hay métodos de pago disponibles ahora mismo.')
        else
          RadioGroup<String>(
            groupValue: method?.id,
            onChanged: (id) => setState(() => _methodId = id),
            child: Column(
              children: [
                for (final m in widget.methods)
                  RadioListTile<String>(
                    value: m.id,
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      m.name,
                      style: const TextStyle(fontWeight: FontWeight.w700),
                    ),
                  ),
              ],
            ),
          ),
        const SizedBox(height: 12),
        const Text(
          'Creamos tu primer pedido ahora y los siguientes en cada fecha, con '
          'el precio de ese día. Cada pedido se paga como cualquier otro y lo '
          'puedes pagar hasta 24 horas después. Puedes pausar o cancelar '
          'cuando quieras.',
          style: TextStyle(fontSize: 13, color: PetbfColors.slate),
        ),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: _sending || zone == null || method == null
              ? null
              : _submit,
          child: Text(_sending ? 'Creando…' : 'Confirmar suscripción'),
        ),
      ],
    );
  }
}
