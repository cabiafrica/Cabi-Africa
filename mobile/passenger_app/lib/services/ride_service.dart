import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';
import 'auth_service.dart';

class PayoutMethod {
  final String id;
  final String type; // 'mpesa' or 'bank'
  final String display; // e.g., "M-Pesa: ***678" or "KCB: ***1234"
  bool isDefault;

  PayoutMethod({
    required this.id,
    required this.type,
    required this.display,
    this.isDefault = false,
  });

  factory PayoutMethod.fromJson(Map<String, dynamic> json) {
    return PayoutMethod(
      id: json['id'] as String,
      type: json['type'] as String,
      display: json['display'] ?? json['accountNumber'] ?? '',
      isDefault: json['isDefault'] as bool? ?? false,
    );
  }
}

class RideHistoryItem {
  final String id;
  final DateTime date;
  final String destination;
  final double price;
  final String status; // 'Completed', 'Cancelled'
  final String driverName;

  RideHistoryItem({
    required this.id,
    required this.date,
    required this.destination,
    required this.price,
    required this.status,
    required this.driverName,
  });
}

class PayoutTransaction {
  final String id;
  final double amount;
  final String destination;
  final String date;
  final String status;

  PayoutTransaction({
    required this.id,
    required this.amount,
    required this.destination,
    required this.date,
    required this.status,
  });

  factory PayoutTransaction.fromJson(Map<String, dynamic> json) {
    return PayoutTransaction(
      id: json['id'] as String,
      amount: (json['amount'] as num).toDouble(),
      destination: json['destination'] ?? json['accountNumber'] ?? '',
      date: json['createdAt'] ?? json['date'] ?? '',
      status: json['status'] as String? ?? 'PENDING',
    );
  }
}

class InsufficientFundsException implements Exception {}

class RideService {
  final http.Client _client;
  String? _authToken;

  RideService({http.Client? client}) : _client = client ?? http.Client();

  String get _dispatchBaseUrl => AppConfig.dispatchApiUrl;
  String get _authBaseUrl => AppConfig.authApiUrl;

  Map<String, String> get _headers {
    final token = _authToken ?? AuthService.activeToken;
    return {
      'Content-Type': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  void setAuthToken(String token) => _authToken = token;

  // Get nearby drivers
  Future<List<Map<String, dynamic>>> getNearbyDrivers({
    required double lat,
    required double lng,
    String? vehicleType,
    double maxDistanceKm = 5.0,
  }) async {
    try {
      final queryParams = {
        'pickupLat': lat.toString(),
        'pickupLng': lng.toString(),
        'maxDistanceKm': maxDistanceKm.toString(),
      };
      if (vehicleType != null) {
        queryParams['vehicleType'] = vehicleType;
      }

      final uri = Uri.parse('$_dispatchBaseUrl/rides/nearby-drivers')
          .replace(queryParameters: queryParams);
      final response = await _client.get(uri, headers: _headers);

      if (response.statusCode == 200 && response.body.isNotEmpty && response.body.trim() != 'null') {
        final data = jsonDecode(response.body);
        return List<Map<String, dynamic>>.from(data['data'] ?? data ?? []);
      }
    } catch (e) {
      debugPrint('Error fetching nearby drivers: $e');
    }
    return [];
  }

  // Fetch dynamic multi-tier fare estimates & trajectory from backend
  Future<Map<String, dynamic>?> estimateFares({
    required double pickupLat,
    required double pickupLng,
    required double dropoffLat,
    required double dropoffLng,
    String? pickupAddress,
    String? dropoffAddress,
  }) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/rides/estimate'),
        headers: _headers,
        body: jsonEncode({
          'pickup': pickupAddress ?? 'Pickup',
          'destination': dropoffAddress ?? 'Destination',
          'pickupCoords': {'lat': pickupLat, 'lng': pickupLng},
          'dropoffCoords': {'lat': dropoffLat, 'lng': dropoffLng},
          'includeTrajectory': true,
        }),
      );
      if (response.statusCode == 200 || response.statusCode == 201) {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic>) {
          return decoded;
        }
      }
    } catch (e) {
      debugPrint('Error estimating fares: $e');
    }
    return null;
  }

  // Create a ride request with vehicle type support and verification status
  Future<Map<String, dynamic>> createRide(
    String passengerId,
    dynamic pickup,
    dynamic dropoff, {
    String? vehicleType,
    bool isVerifiedPassenger = true,
    String? verificationMethod,
    String paymentMethod = 'CASH',
    double fare = 0,
  }) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/rides'),
        headers: _headers,
        body: jsonEncode({
          'passengerId': passengerId,
          'pickupLocation': pickup,
          'dropoffLocation': dropoff,
          'vehicleType': vehicleType,
          'isVerifiedPassenger': isVerifiedPassenger,
          if (verificationMethod != null) 'verificationMethod': verificationMethod,
          'paymentMethod': paymentMethod,
          'fare': fare,
        }),
      );
      if (response.statusCode == 201 || response.statusCode == 200) {
        if (response.body.isNotEmpty && response.body.trim() != 'null') {
          return jsonDecode(response.body);
        }
      }
      debugPrint(
          'Failed to create ride: ${response.statusCode} ${response.body}');
    } catch (e) {
      debugPrint('Error creating ride: $e');
    }
    return {'id': null, 'status': 'ERROR'};
  }

  Future<Map<String, dynamic>?> getCurrentRide(
      String userId, String role) async {
    try {
      final response = await _client.get(
        Uri.parse('$_dispatchBaseUrl/rides/current?userId=$userId&role=$role'),
        headers: _headers,
      );
      if (response.statusCode == 200 && response.body.isNotEmpty && response.body.trim() != 'null') {
        final decoded = jsonDecode(response.body);
        if (decoded is Map<String, dynamic>) {
          return decoded;
        }
      }
    } catch (e) {
      debugPrint('Error fetching current ride: $e');
    }
    return null;
  }

  // Cancel a ride request
  Future<bool> cancelRide(String rideId, {String reason = 'Passenger cancelled'}) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/rides/$rideId/cancel'),
        headers: _headers,
        body: jsonEncode({'reason': reason}),
      );
      if (response.statusCode == 200 || response.statusCode == 201) {
        return true;
      }
      debugPrint('Failed to cancel ride: ${response.statusCode} ${response.body}');
    } catch (e) {
      debugPrint('Error cancelling ride: $e');
    }
    return false;
  }

  // Notify driver has arrived at pickup location
  Future<void> notifyArrival(String rideId) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/rides/$rideId/arrive-at-stop'),
        headers: _headers,
        body: jsonEncode({'stopIndex': 0}),
      );
      if (response.statusCode != 200 && response.statusCode != 201) {
        debugPrint('notifyArrival failed: ${response.statusCode} ${response.body}');
      }
    } catch (e) {
      debugPrint('Error notifying arrival: $e');
    }
  }

  // Rate a passenger after a ride
  Future<void> ratePassenger(String rideId, int rating, String comment) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/rides/$rideId/rate'),
        headers: _headers,
        body: jsonEncode({'rating': rating, 'comment': comment, 'role': 'DRIVER'}),
      );
      if (response.statusCode != 200 && response.statusCode != 201) {
        debugPrint('ratePassenger failed: ${response.statusCode} ${response.body}');
      }
    } catch (e) {
      debugPrint('Error rating passenger: $e');
    }
  }

  // Start the trip (driver begins journey)
  Future<void> startTrip(String rideId) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/rides/$rideId/start'),
        headers: _headers,
      );
      if (response.statusCode != 200 && response.statusCode != 201) {
        debugPrint('startTrip failed: ${response.statusCode} ${response.body}');
      }
    } catch (e) {
      debugPrint('Error starting trip: $e');
    }
  }

  // Complete the trip
  Future<void> completeTrip(String rideId) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/rides/$rideId/complete'),
        headers: _headers,
      );
      if (response.statusCode != 200 && response.statusCode != 201) {
        debugPrint('completeTrip failed: ${response.statusCode} ${response.body}');
      }
    } catch (e) {
      debugPrint('Error completing trip: $e');
    }
  }

  // Request a payout — delegates to auth-service Postgres wallet/payout endpoint
  Future<Map<String, dynamic>> requestPayout(double amount, {String? paymentMethod}) async {
    final response = await _client.post(
      Uri.parse('$_authBaseUrl/payouts/request'),
      headers: _headers,
      body: jsonEncode({
        'amount': amount,
        if (paymentMethod != null) 'paymentMethod': paymentMethod,
      }),
    );
    final body = response.body.isNotEmpty ? jsonDecode(response.body) : {};
    if (response.statusCode != 200 && response.statusCode != 201) {
      final msg = (body is Map ? body['message']?.toString() : null) ??
          'Payout request failed (${response.statusCode}).';
      if (response.statusCode == 400 && msg.toLowerCase().contains('insufficient')) {
        throw InsufficientFundsException();
      }
      throw Exception(msg);
    }
    return body is Map<String, dynamic> ? body : {'status': 'PENDING'};
  }

  Future<List<PayoutMethod>> getPayoutMethods() async {
    try {
      final response = await _client.get(
        Uri.parse('$_authBaseUrl/payout-methods'),
        headers: _headers,
      );
      if (response.statusCode == 200) {
        final List data = jsonDecode(response.body);
        return data.map((j) => PayoutMethod.fromJson(j)).toList();
      }
    } catch (e) {
      debugPrint('Error fetching payout methods: $e');
    }
    return [];
  }

  Future<PayoutMethod?> getDefaultPayoutMethod() async {
    final methods = await getPayoutMethods();
    try {
      return methods.firstWhere((m) => m.isDefault);
    } catch (_) {
      return methods.isNotEmpty ? methods.first : null;
    }
  }

  Future<void> setDefaultPayoutMethod(String id) async {
    try {
      await _client.patch(
        Uri.parse('$_authBaseUrl/payout-methods/$id/default'),
        headers: _headers,
      );
    } catch (e) {
      debugPrint('Error setting default payout method: $e');
    }
  }

  Future<void> deletePayoutMethod(String id) async {
    try {
      await _client.delete(
        Uri.parse('$_authBaseUrl/payout-methods/$id'),
        headers: _headers,
      );
    } catch (e) {
      debugPrint('Error deleting payout method: $e');
    }
  }

  Future<void> addPayoutMethod(
    String type,
    String details, {
    String? bankName,
    String? accountName,
  }) async {
    final response = await _client.post(
      Uri.parse('$_authBaseUrl/payout-methods'),
      headers: _headers,
      body: jsonEncode({
        'type': type,
        'accountNumber': details,
        if (bankName != null && bankName.isNotEmpty) 'bankName': bankName,
        if (accountName != null && accountName.isNotEmpty) 'accountName': accountName,
      }),
    );
    if (response.statusCode != 200 && response.statusCode != 201) {
      final body = response.body.isNotEmpty ? jsonDecode(response.body) : {};
      final msg = (body is Map ? body['message']?.toString() : null) ??
          'Failed to save payout method (${response.statusCode}).';
      throw Exception(msg);
    }
  }

  Future<List<RideHistoryItem>> getRideHistory(String userId) async {
    try {
      final response = await _client
          .get(Uri.parse('$_dispatchBaseUrl/rides/admin/users/$userId/rides'),
              headers: _headers);

      if (response.statusCode == 200) {
        final data = jsonDecode(response.body);
        final List rides = data['data'];
        return rides.map<RideHistoryItem>((r) {
          final dest = r['dropoffLocation'] is Map
              ? r['dropoffLocation']['address']
              : 'Unknown';
          return RideHistoryItem(
            id: r['id'],
            date: DateTime.tryParse(r['createdAt']) ?? DateTime.now(),
            destination: dest ?? 'Unknown',
            price: double.tryParse(r['fare']?.toString() ?? '0') ?? 0.0,
            status: r['status'] ?? 'Completed',
            driverName: r['driver']?['name'] ?? 'Driver',
          );
        }).toList();
      }
    } catch (e) {
      debugPrint('Error fetching history: $e');
    }
    return [];
  }

  Future<Map<String, dynamic>> getWalletDetails() async {
    try {
      final response = await _client.get(
        Uri.parse('$_authBaseUrl/payment/wallet'),
        headers: _headers,
      );
      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      } else {
        debugPrint('Wallet fetch failed: ${response.statusCode} ${response.body}');
      }
    } catch (e) {
      debugPrint('Error fetching wallet details: $e');
    }
    return {
      'balance': 0.0,
      'transactions': [],
      'payoutMethod': {'bankName': 'Not set', 'accountNumber': '—'},
    };
  }

  Future<Map<String, dynamic>> getPackageDeliveryFare({
    required dynamic pickup,
    required dynamic destination,
    required String packageSize,
  }) async {
    try {
      final uri = Uri.parse('$_dispatchBaseUrl/dispatch/rides/package-fare')
          .replace(queryParameters: {
        'packageSize': packageSize,
        'pickupLat': pickup['lat']?.toString() ?? '',
        'pickupLng': pickup['lng']?.toString() ?? '',
        'destLat': destination['lat']?.toString() ?? '',
        'destLng': destination['lng']?.toString() ?? '',
      });
      final response = await _client.get(uri, headers: _headers);
      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      }
    } catch (e) {
      debugPrint('Error fetching package delivery fare: $e');
    }
    return {'fare': 0.0};
  }

  Future<void> createPackageDelivery({
    required dynamic pickup,
    required dynamic destination,
    required String packageSize,
    required String packageDescription,
    required String pickupContact,
    required String dropoffContact,
    required double fare,
  }) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/dispatch/rides/package'),
        headers: _headers,
        body: jsonEncode({
          'pickupLocation': pickup,
          'dropoffLocation': destination,
          'packageSize': packageSize,
          'packageDescription': packageDescription,
          'pickupContact': pickupContact,
          'dropoffContact': dropoffContact,
          'fare': fare,
          'rideType': 'PACKAGE',
        }),
      );
      if (response.statusCode != 200 && response.statusCode != 201) {
        debugPrint('createPackageDelivery failed: ${response.statusCode} ${response.body}');
      }
    } catch (e) {
      debugPrint('Error creating package delivery: $e');
    }
  }

  Future<List<Map<String, dynamic>>> getScheduledRides() async {
    try {
      final response = await _client.get(
        Uri.parse('$_dispatchBaseUrl/scheduled-rides/my'),
        headers: _headers,
      );
      if (response.statusCode == 200) {
        final data = jsonDecode(response.body);
        if (data is List) {
          return List<Map<String, dynamic>>.from(data);
        }
        return List<Map<String, dynamic>>.from(data['data'] ?? []);
      }
    } catch (e) {
      debugPrint('Error fetching scheduled rides: $e');
    }
    return [];
  }

  Future<Map<String, dynamic>> createScheduledRide({
    required double pickupLat,
    required double pickupLng,
    required String pickupAddress,
    required double dropoffLat,
    required double dropoffLng,
    required String dropoffAddress,
    required DateTime scheduledAt,
    String vehicleType = 'STANDARD',
    String? flightNumber,
    String? notes,
  }) async {
    final response = await _client.post(
      Uri.parse('$_dispatchBaseUrl/scheduled-rides'),
      headers: _headers,
      body: jsonEncode({
        'pickupLocation': {
          'lat': pickupLat,
          'lng': pickupLng,
          'address': pickupAddress,
        },
        'dropoffLocation': {
          'lat': dropoffLat,
          'lng': dropoffLng,
          'address': dropoffAddress,
        },
        'scheduledAt': scheduledAt.toUtc().toIso8601String(),
        'vehicleType': vehicleType,
        if (flightNumber != null && flightNumber.trim().isNotEmpty)
          'flightNumber': flightNumber.trim(),
        if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
      }),
    );

    final decoded = response.body.isNotEmpty ? jsonDecode(response.body) : {};
    if (response.statusCode == 200 || response.statusCode == 201) {
      return Map<String, dynamic>.from(decoded as Map);
    }
    final msg = (decoded is Map && decoded['message'] != null)
        ? (decoded['message'] is List
            ? (decoded['message'] as List).join(', ')
            : decoded['message'].toString())
        : 'Unable to schedule ride (${response.statusCode})';
    throw Exception(msg);
  }

  Future<Map<String, dynamic>> cancelScheduledRide(String rideId) async {
    final response = await _client.post(
      Uri.parse('$_dispatchBaseUrl/scheduled-rides/$rideId/cancel'),
      headers: _headers,
    );
    final decoded = response.body.isNotEmpty ? jsonDecode(response.body) : {};
    if (response.statusCode == 200 || response.statusCode == 204) {
      return decoded is Map<String, dynamic>
          ? decoded
          : {'cancelled': true, 'message': 'Scheduled ride cancelled.'};
    }
    final msg = (decoded is Map && decoded['message'] != null)
        ? decoded['message'].toString()
        : 'Unable to cancel scheduled ride';
    throw Exception(msg);
  }

  Future<List<Map<String, dynamic>>> getIncentives() async {
    try {
      final response = await _client.get(
        Uri.parse('$_authBaseUrl/incentives'),
        headers: _headers,
      );
      if (response.statusCode == 200) {
        final data = jsonDecode(response.body);
        return List<Map<String, dynamic>>.from(data['data'] ?? data ?? []);
      }
    } catch (e) {
      debugPrint('Error fetching incentives: $e');
    }
    return [];
  }

  Future<Map<String, dynamic>> getPassengerRating() async {
    try {
      final response = await _client.get(
        Uri.parse('$_authBaseUrl/ratings/passenger-summary'),
        headers: _headers,
      );
      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      }
    } catch (e) {
      debugPrint('Error fetching passenger rating: $e');
    }
    return {'rating': 5.0, 'totalRides': 0};
  }

  Future<Map<String, dynamic>> getDriverPerformance() async {
    try {
      final response = await _client.get(
        Uri.parse('$_authBaseUrl/ratings/driver-performance'),
        headers: _headers,
      );
      if (response.statusCode == 200) {
        return jsonDecode(response.body);
      }
    } catch (e) {
      debugPrint('Error fetching driver performance: $e');
    }
    return {'rating': 4.9, 'acceptanceRate': 0.95};
  }

  Future<void> acceptRide(String rideId) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/rides/$rideId/accept'),
        headers: _headers,
      );
      if (response.statusCode != 200 && response.statusCode != 201) {
        debugPrint('acceptRide failed: ${response.statusCode} ${response.body}');
      }
    } catch (e) {
      debugPrint('Error accepting ride: $e');
    }
  }

  Future<void> rejectRide(String rideId) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/rides/$rideId/reject'),
        headers: _headers,
      );
      if (response.statusCode != 200 && response.statusCode != 201) {
        debugPrint('rejectRide failed: ${response.statusCode} ${response.body}');
      }
    } catch (e) {
      debugPrint('Error rejecting ride: $e');
    }
  }

  Future<List<PayoutTransaction>> getPayoutHistory() async {
    try {
      final response = await _client.get(
        Uri.parse('$_authBaseUrl/payouts/history'),
        headers: _headers,
      );
      if (response.statusCode == 200 && response.body.isNotEmpty) {
        final List data = jsonDecode(response.body);
        return data.map((j) {
          return PayoutTransaction(
            id: (j['id'] ?? '').toString(),
            amount: (j['amount'] as num?)?.toDouble() ?? 0.0,
            destination: (j['destination'] ?? j['paymentMethod'] ?? 'Account').toString(),
            date: (j['date'] ?? '').toString(),
            status: (j['status'] ?? 'PENDING').toString(),
          );
        }).toList();
      }
    } catch (e) {
      debugPrint('Error fetching payout history: $e');
    }
    return [];
  }

  Future<void> confirmCashPayment(String rideId, {double? amount}) async {
    final response = await _client.post(
      Uri.parse('$_dispatchBaseUrl/rides/$rideId/confirm-cash'),
      headers: _headers,
      body: jsonEncode({if (amount != null) 'amount': amount}),
    );
    if (response.statusCode != 200 && response.statusCode != 201) {
      debugPrint('confirmCashPayment failed: ${response.statusCode} ${response.body}');
    }
  }

  Future<void> initiateMpesaPayment(String rideId) async {
    throw Exception('M-Pesa payments are currently disabled. Please use Cash or Wallet.');
  }

  Future<bool> checkMpesaPaymentStatus(String rideId) async {
    return false;
  }

  Future<void> rateDriver(String rideId, int rating, [String? comment]) async {
    return submitRating(
      rideId: rideId,
      rating: rating.toDouble(),
      comment: comment,
      role: 'PASSENGER',
    );
  }

  Future<void> submitRating({
    required String rideId,
    required double rating,
    String? comment,
    String role = 'PASSENGER',
  }) async {
    try {
      final response = await _client.post(
        Uri.parse('$_dispatchBaseUrl/rides/$rideId/rate'),
        headers: _headers,
        body: jsonEncode({
          'rating': rating.round(),
          'comment': comment,
          'role': role,
        }),
      );
      if (response.statusCode != 200 && response.statusCode != 201) {
        debugPrint('submitRating failed: ${response.statusCode} ${response.body}');
        throw Exception('Failed to submit rating: ${response.body}');
      }
    } catch (e) {
      debugPrint('Error rating ride: $e');
      rethrow;
    }
  }
}
