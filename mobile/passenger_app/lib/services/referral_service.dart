import 'dart:convert';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';
import 'auth_service.dart';

class PassengerReferralService {
  String get baseUrl => AppConfig.referralApiUrl;
  final AuthService _authService = AuthService();

  Future<Map<String, String>> _authHeaders() async {
    final token = await _authService.getToken();
    return {
      'Content-Type': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  // Get the passenger's own referral code to share
  Future<String?> getReferralCode(String userId) async {
    try {
      final headers = await _authHeaders();
      final response = await http.get(
        Uri.parse('$baseUrl/admin/referral/code?userId=$userId'),
        headers: headers,
      );

      if (response.statusCode == 200) {
        final data = jsonDecode(response.body);
        return data['code'];
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  // Apply a referral code from someone else
  Future<Map<String, dynamic>> applyReferralCode(
      String userId, String code, {String? deviceId, String? imeiHash}) async {
    try {
      final headers = await _authHeaders();
      final response = await http.post(
        Uri.parse('$baseUrl/admin/referral/apply'),
        headers: headers,
        body: jsonEncode({
          'userId': userId,
          'code': code,
          'userType': 'passenger',
          if (deviceId != null) 'deviceId': deviceId,
          if (imeiHash != null) 'imeiHash': imeiHash,
        }),
      );

      if (response.statusCode == 200 || response.statusCode == 201) {
        return jsonDecode(response.body);
      } else {
        return {
          'success': false,
          'message':
              jsonDecode(response.body)['message'] ?? 'Failed to apply code'
        };
      }
    } catch (e) {
      return {'success': false, 'message': e.toString()};
    }
  }

  Future<Map<String, dynamic>> getReferralHistory(String userId) async {
    try {
      final headers = await _authHeaders();
      if (!headers.containsKey('Authorization')) {
        return {'totalEarned': 0, 'pendingEscrow': 0, 'history': []};
      }
      final response = await http.get(
        Uri.parse('$baseUrl/admin/referral/passenger/commissions?userId=$userId'),
        headers: headers,
      );
      if (response.statusCode == 200) {
        final data = jsonDecode(response.body);
        return {
          'totalEarned': data['availableBalance'] ?? 0.0,
          'pendingEscrow': data['pendingEscrowBalance'] ?? 0.0,
          'referredPassengers': data['referredPassengersCount'] ?? 0,
          'referredDrivers': data['referredDriversCount'] ?? 0,
          'history': data['history'] ?? [],
        };
      }
      return {'totalEarned': 0, 'pendingEscrow': 0, 'history': []};
    } catch (e) {
      return {'totalEarned': 0, 'pendingEscrow': 0, 'history': [], 'error': e.toString()};
    }
  }
}
