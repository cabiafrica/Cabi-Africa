import '../config/app_config.dart';
import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:image_picker/image_picker.dart';

/// A service class responsible for authenticated document verification API communication.
class DocumentService {
  String get _verificationBaseUrl => AppConfig.verificationApiUrl;

  final http.Client _client;
  final FlutterSecureStorage _storage;

  DocumentService({http.Client? client, FlutterSecureStorage? storage})
      : _client = client ?? http.Client(),
        _storage = storage ?? const FlutterSecureStorage();

  Future<Map<String, String>> _authHeaders() async {
    String? token;
    for (final key in const ['driver_token', 'jwt_token', 'auth_token', 'access_token']) {
      try {
        final value = await _storage.read(key: key);
        if (value != null && value.isNotEmpty) {
          token = value;
          break;
        }
      } catch (_) {}
    }
    return {
      if (token != null) 'Authorization': 'Bearer $token',
    };
  }

  /// Fetches the current status of documents for the logged-in driver.
  Future<List<Map<String, dynamic>>> fetchDocumentStatus() async {
    final headers = await _authHeaders();
    final response = await _client.get(
      Uri.parse('$_verificationBaseUrl/document/me'),
      headers: headers,
    );

    if (response.statusCode == 200) {
      final decoded = jsonDecode(response.body);
      if (decoded is List) {
        return decoded.cast<Map<String, dynamic>>();
      }
      if (decoded is Map<String, dynamic> && decoded['documents'] is List) {
        return List<Map<String, dynamic>>.from(decoded['documents']);
      }
      return [];
    } else {
      throw Exception('Failed to load document status: ${response.statusCode}');
    }
  }

  /// Uploads a single document file to the live verification service.
  Future<void> uploadDocument(String docName, XFile image) async {
    final headers = await _authHeaders();
    final request = http.MultipartRequest(
      'POST',
      Uri.parse('$_verificationBaseUrl/document/upload'),
    );
    request.headers.addAll(headers);
    request.fields['documentType'] = docName;
    final bytes = await image.readAsBytes();
    request.files.add(
      http.MultipartFile.fromBytes('document', bytes, filename: image.name),
    );

    final response = await _client.send(request);

    if (response.statusCode != 200 && response.statusCode != 201) {
      throw Exception(
        'Failed to upload document. Status code: ${response.statusCode}',
      );
    }
  }

  /// Triggers final compliance status refresh after uploads.
  Future<void> submitForReview() async {
    await fetchDocumentStatus();
  }

  /// Fetches the submission history for the logged-in driver.
  Future<List<Map<String, dynamic>>> fetchDocumentHistory() async {
    return fetchDocumentStatus();
  }
}
