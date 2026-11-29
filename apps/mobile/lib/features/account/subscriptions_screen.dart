import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:material_ui/material_ui.dart';

import '../../core/api_client.dart';
import '../../core/format.dart';
import '../../core/providers.dart';
import '../../core/theme.dart';
import '../../models/shop.dart';
import '../../models/subscriptions.dart';
import '../../widgets/common.dart';

/// Las suscripciones del cliente: cambiar, pausar, reanudar y cancelar.
class SubscriptionsScreen extends ConsumerWidget {
  const SubscriptionsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final subs = ref.watch(subscriptionsProvider);
    final notifier = ref.read(subscriptionsProvider.notifier);

    Widget body;
    if (subs.items.isEmpty && subs.error != null) {
      body = ErrorView(error: subs.error!, onRetry: notifier.refresh);
    } else if (subs.items.isEmpty && subs.loading) {
      body = const LoadingView();
    } else if (subs.isEmpty) {
      body = EmptyView(
        icon: Icons.autorenew,
        title: 'Todavía no tienes suscripciones',
        message: 'Busca «Recibirlo cada cierto tiempo» en la ficha de un alimento o de la arena.',
        action: FilledButton(
          onPressed: () => context.go('/productos'),
          child: const Text('Ver productos'),
        ),
      );
    } else {
      body = RefreshIndicator(
        onRefresh: notifier.refresh,
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const Text(
              'Recibe tu alimento y tu arena sin acordarte: en cada fecha '
              'creamos el pedido con el precio de ese día y te avisamos por '
              'correo. Tú lo pagas como cualquier otro.',
              style: TextStyle(color: PetbfColors.slate),
            ),
            const SizedBox(height: 16),
            for (final s in subs.items) ...[
              SubscriptionCard(key: ValueKey(s.id), subscription: s),
              const SizedBox(height: 12),
            ],
            if (subs.error != null)
              TextButton(
                onPressed: notifier.loadMore,
                child: Text('${messageOf(subs.error!)} Reintentar'),
              )
            else if (subs.loading)
              const LoadingView()
            else if (subs.hasMore)
              TextButton(
                onPressed: notifier.loadMore,
                child: const Text('Ver más'),
              ),
          ],
        ),
      );
    }
    return Scaffold(
      appBar: AppBar(title: const Text('Mis suscripciones')),
      body: body,
    );
  }
}

class SubscriptionCard extends ConsumerStatefulWidget {
  const SubscriptionCard({super.key, required this.subscription});
  final Subscription subscription;

  @override
  ConsumerState<SubscriptionCard> createState() => _SubscriptionCardState();
}

class _SubscriptionCardState extends ConsumerState<SubscriptionCard> {
  bool _busy = false;

  Subscription get _sub => widget.subscription;

  /// Ejecuta una acción de la API y deja la lista al día con su respuesta.
  Future<void> _run(Future<Subscription> Function() action, String done) async {
    if (_busy) return;
    setState(() => _busy = true);
    final notifier = ref.read(subscriptionsProvider.notifier);
    try {
      notifier.replace(await action());
      if (mounted) showMessage(context, done);
    } on ApiException catch (e) {
      if (!mounted) return;
      showMessage(context, e.message);
      // Cambió de estado desde otro lado (el sistema la pausó, la web): se recarga.
      if (e.status == 409 || e.isNotFound) await notifier.refresh();
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _cancel() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        title: const Text('¿Cancelar esta suscripción?'),
        content: const Text(
          'No crearemos más pedidos. Los que ya existen se pagan o se '
          'cancelan como siempre.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: const Text('No, volver'),
          ),
          FilledButton(
            style: FilledButton.styleFrom(backgroundColor: PetbfColors.danger),
            onPressed: () => Navigator.pop(dialog, true),
            child: const Text('Sí, cancelar'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    await _run(
      () => ref.read(apiProvider).cancelSubscription(_sub.id),
      'Cancelaste la suscripción.',
    );
  }

  Future<void> _edit() async {
    final changed = await showModalBottomSheet<(int, int)>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (_) => _EditSheet(subscription: _sub),
    );
    if (changed == null) return;
    final (quantity, intervalDays) = changed;
    await _run(
      () => ref
          .read(apiProvider)
          .updateSubscription(
            _sub.id,
            quantity: quantity,
            intervalDays: intervalDays,
          ),
      'Guardamos los cambios.',
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = _sub;
    final text = Theme.of(context).textTheme;
    final active = s.status == SubscriptionStatus.active;
    return Semantics(
      container: true,
      label: 'Suscripción de ${s.variant.productName}',
      child: Panel(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: InkWell(
                    onTap: () =>
                        context.push('/productos/${s.variant.productSlug}'),
                    child: Text(
                      '${s.variant.productName} (${s.variant.name})',
                      style: text.titleMedium,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                Text(
                  s.status.label,
                  style: TextStyle(
                    fontWeight: FontWeight.w800,
                    color: active ? PetbfColors.petbf : PetbfColors.slate,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              '${s.quantity} ${s.quantity == 1 ? 'unidad' : 'unidades'} '
              '${intervalLabel(s.intervalDays).toLowerCase()} · precio de hoy '
              '${formatUsd(s.todayUsdCents)}',
            ),
            if (active) Text('Próximo pedido: ${formatDateTime(s.nextRunAt)}'),
            if (s.status == SubscriptionStatus.paused && s.lastError != null)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Panel(
                  color: PetbfColors.dangerSoft,
                  child: Text(
                    'La pausamos porque no pudimos crear el pedido: '
                    '${s.lastError}',
                    style: const TextStyle(color: PetbfColors.danger),
                  ),
                ),
              ),
            const SizedBox(height: 6),
            if (s.address case final a?)
              Text(
                'Envío a ${a.recipientName}, ${a.line1}, ${a.city} · '
                '${s.shippingZoneName} · paga con ${s.paymentMethodName}',
                style: const TextStyle(fontSize: 13, color: PetbfColors.slate),
              )
            else
              const Text(
                'Esta suscripción se quedó sin dirección de envío.',
                style: TextStyle(fontSize: 13, color: PetbfColors.danger),
              ),
            for (final o in s.orders)
              InkWell(
                onTap: () => context.push('/pedidos/${o.id}'),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(
                          text: 'Pedido ${o.code}',
                          style: const TextStyle(
                            color: PetbfColors.petbf,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        TextSpan(
                          text:
                              ' · ${o.status.label} · ${formatUsd(o.totalUsdCents)}',
                        ),
                      ],
                    ),
                    style: const TextStyle(fontSize: 13),
                  ),
                ),
              ),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              children: [
                OutlinedButton(
                  onPressed: _busy ? null : _edit,
                  child: const Text('Cambiar'),
                ),
                if (active)
                  OutlinedButton(
                    onPressed: _busy
                        ? null
                        : () => _run(
                            () => ref.read(apiProvider).pauseSubscription(s.id),
                            'Pausaste la suscripción.',
                          ),
                    child: const Text('Pausar'),
                  )
                else
                  FilledButton(
                    onPressed: _busy
                        ? null
                        : () => _run(
                            () =>
                                ref.read(apiProvider).resumeSubscription(s.id),
                            'Reanudaste la suscripción: tu próximo pedido llega pronto.',
                          ),
                    child: const Text('Reanudar'),
                  ),
                TextButton(
                  onPressed: _busy ? null : _cancel,
                  style: TextButton.styleFrom(
                    foregroundColor: PetbfColors.danger,
                  ),
                  child: const Text('Cancelar suscripción'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

/// Hoja para cambiar las unidades y la frecuencia.
class _EditSheet extends StatefulWidget {
  const _EditSheet({required this.subscription});
  final Subscription subscription;

  @override
  State<_EditSheet> createState() => _EditSheetState();
}

class _EditSheetState extends State<_EditSheet> {
  late int _quantity = widget.subscription.quantity;
  late int _days = widget.subscription.intervalDays;

  @override
  Widget build(BuildContext context) {
    final s = widget.subscription;
    final options = {...subscriptionIntervals, s.intervalDays}.toList()..sort();
    final unchanged = _quantity == s.quantity && _days == s.intervalDays;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        20,
        0,
        20,
        20 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'Cambiar suscripción',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              const Expanded(child: Text('Unidades por entrega')),
              QuantityStepper(
                value: _quantity,
                max: subscriptionMaxQuantity,
                label: 'Unidades por entrega',
                onChanged: (v) => setState(() => _quantity = v),
              ),
            ],
          ),
          const SizedBox(height: 16),
          DropdownButtonFormField<int>(
            initialValue: _days,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Frecuencia'),
            items: [
              for (final d in options)
                DropdownMenuItem(value: d, child: Text(intervalLabel(d))),
            ],
            onChanged: (v) => setState(() => _days = v ?? _days),
          ),
          const SizedBox(height: 20),
          FilledButton(
            onPressed: unchanged
                ? null
                : () => Navigator.pop(context, (_quantity, _days)),
            child: const Text('Guardar cambios'),
          ),
        ],
      ),
    );
  }
}
