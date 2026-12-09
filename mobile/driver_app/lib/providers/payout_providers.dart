import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:driver_app/providers/auth_provider.dart';
import 'package:driver_app/models/payout_dto.dart';
import '../services/payout_api_service.dart';

/// Provider to fetch the driver's available earnings (skips unauthenticated states).
final availableEarningsProvider = FutureProvider.autoDispose<double>((ref) {
  final auth = ref.watch(authProvider);
  if (auth is! Authenticated || auth.userId == null) {
    return Future.value(0.0);
  }
  final payoutApiService = ref.watch(payoutApiServiceProvider);
  return payoutApiService.getAvailableEarnings(auth.userId!, token: auth.token);
});

/// Controller for handling the payout request logic.
final requestPayoutControllerProvider = StateNotifierProvider.autoDispose<
    RequestPayoutController, AsyncValue<void>>((ref) {
  final auth = ref.watch(authProvider);
  final token = auth is Authenticated ? auth.token : null;
  return RequestPayoutController(ref.watch(payoutApiServiceProvider), token: token);
});

class RequestPayoutController extends StateNotifier<AsyncValue<void>> {
  final PayoutApiService _payoutApiService;
  final String? _token;

  RequestPayoutController(this._payoutApiService, {String? token})
      : _token = token,
        super(const AsyncData(null));

  Future<void> submitRequest(RequestPayoutDto request) async {
    state = const AsyncValue.loading();
    state = await AsyncValue.guard(
      () => _payoutApiService.requestPayout(request, token: _token),
    );
  }
}
