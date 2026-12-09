import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import '../config/app_config.dart';

// Import the new screen
import 'weekly_statements_screen.dart';

class EarningsSummary {
  final double tripEarnings;
  final double commissionEarnings;
  final double total;

  EarningsSummary({
    required this.tripEarnings,
    required this.commissionEarnings,
    required this.total,
  });

  factory EarningsSummary.fromJson(Map<String, dynamic> json) {
    return EarningsSummary(
      tripEarnings: (json['tripEarnings'] as num).toDouble(),
      commissionEarnings: (json['commissionEarnings'] as num).toDouble(),
      total: (json['total'] as num).toDouble(),
    );
  }
}

class Transaction {
  final String id;
  final String date;
  final String type;
  final double amount;
  final String description;

  Transaction({
    required this.id,
    required this.date,
    required this.type,
    required this.amount,
    required this.description,
  });

  factory Transaction.fromJson(Map<String, dynamic> json) {
    return Transaction(
      id: json['id'],
      date: json['date'],
      type: json['type'],
      amount: (json['amount'] as num).toDouble(),
      description: json['description'],
    );
  }
}

class EarningsData {
  final Map<String, EarningsSummary> summary;
  final List<Transaction> recentTransactions;

  EarningsData({required this.summary, required this.recentTransactions});

  factory EarningsData.fromJson(Map<String, dynamic> json) {
    return EarningsData(
      summary: (json['summary'] as Map<String, dynamic>).map(
        (key, value) => MapEntry(key, EarningsSummary.fromJson(value)),
      ),
      recentTransactions: (json['recentTransactions'] as List)
          .map((item) => Transaction.fromJson(item))
          .toList(),
    );
  }
}

class EarningsService {
  final FlutterSecureStorage _storage = const FlutterSecureStorage();

  Future<Map<String, String>> _authHeaders() async {
    final token = await _storage.read(key: 'jwt_token');
    return {
      'Content-Type': 'application/json',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  Future<Map<String, dynamic>> _fetchPeriod(String period, Map<String, String> headers) async {
    try {
      final res = await http
          .get(
            Uri.parse('${AppConfig.authApiUrl}/earnings/history?period=$period'),
            headers: headers,
          )
          .timeout(const Duration(seconds: 12));
      if (res.statusCode == 200 && res.body.isNotEmpty) {
        final decoded = jsonDecode(res.body);
        if (decoded is Map<String, dynamic>) return decoded;
      }
    } catch (e) {
      debugPrint('Error fetching $period earnings: $e');
    }
    return {'totalEarnings': 0.0, 'transactions': []};
  }

  Future<EarningsData> fetchMyEarnings() async {
    final headers = await _authHeaders();
    final results = await Future.wait([
      _fetchPeriod('TODAY', headers),
      _fetchPeriod('WEEK', headers),
      _fetchPeriod('MONTH', headers),
    ]);

    EarningsSummary toSummary(Map<String, dynamic> data) {
      final total = (data['totalEarnings'] as num?)?.toDouble() ?? 0.0;
      double commissionTotal = 0.0;
      final txs = data['transactions'];
      if (txs is List) {
        for (final tx in txs) {
          if (tx is Map && (tx['type']?.toString().toUpperCase() == 'COMMISSION')) {
            commissionTotal += ((tx['amount'] as num?)?.toDouble() ?? 0.0).abs();
          }
        }
      }
      return EarningsSummary(
        tripEarnings: total,
        commissionEarnings: commissionTotal,
        total: total,
      );
    }

    final rawTxs = (results[1]['transactions'] as List?) ?? [];
    final recentTxs = rawTxs
        .whereType<Map>()
        .map((t) => Transaction(
              id: (t['id'] ?? '').toString(),
              date: (t['date'] ?? '').toString(),
              type: (t['type'] ?? 'TRANSACTION').toString(),
              amount: (t['amount'] as num?)?.toDouble() ?? 0.0,
              description: (t['description'] ?? t['type'] ?? 'Wallet Entry').toString(),
            ))
        .toList();

    return EarningsData(
      summary: {
        'today': toSummary(results[0]),
        'thisWeek': toSummary(results[1]),
        'thisMonth': toSummary(results[2]),
      },
      recentTransactions: recentTxs,
    );
  }

  Future<void> requestPayout(double amount) async {
    if (amount < 50) {
      throw Exception('Minimum payout request is KES 50.00.');
    }
    final headers = await _authHeaders();
    final res = await http
        .post(
          Uri.parse('${AppConfig.authApiUrl}/payouts/request'),
          headers: headers,
          body: jsonEncode({'amount': amount}),
        )
        .timeout(const Duration(seconds: 15));
    if (res.statusCode != 200 && res.statusCode != 201) {
      String msg = 'Payout request failed (${res.statusCode}).';
      try {
        final decoded = jsonDecode(res.body);
        if (decoded is Map && decoded['message'] != null) {
          msg = decoded['message'].toString();
        }
      } catch (_) {}
      throw Exception(msg);
    }
  }
}

// --- WIDGET IMPLEMENTATION ---

class MyEarningsScreen extends StatefulWidget {
  final EarningsService? earningsService;

  const MyEarningsScreen({super.key, this.earningsService});

  @override
  State<MyEarningsScreen> createState() => _MyEarningsScreenState();
}

class _MyEarningsScreenState extends State<MyEarningsScreen> {
  late Future<EarningsData> _earningsFuture;
  late final EarningsService _earningsService;
  String _selectedPeriod = 'thisWeek';

  @override
  void initState() {
    super.initState();
    _earningsService = widget.earningsService ?? EarningsService();
    _earningsFuture = _earningsService.fetchMyEarnings();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('My Earnings')),
      body: FutureBuilder<EarningsData>(
        future: _earningsFuture,
        builder: (context, snapshot) {
          if (snapshot.connectionState == ConnectionState.waiting) {
            return const Center(child: CircularProgressIndicator());
          }
          if (snapshot.hasError) {
            return Center(child: Text('Error: ${snapshot.error}'));
          }
          if (!snapshot.hasData) {
            return const Center(child: Text('No earnings data available.'));
          }

          final earningsData = snapshot.data!;
          final summary = earningsData.summary[_selectedPeriod]!;

          return SingleChildScrollView(
            padding: const EdgeInsets.all(16.0),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // Period Selector
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'today', label: Text('Today')),
                    ButtonSegment(value: 'thisWeek', label: Text('Week')),
                    ButtonSegment(value: 'thisMonth', label: Text('Month')),
                  ],
                  selected: {_selectedPeriod},
                  onSelectionChanged: (newSelection) {
                    setState(() => _selectedPeriod = newSelection.first);
                  },
                ),
                const SizedBox(height: 24),

                // Summary Card
                Card(
                  elevation: 4,
                  child: Padding(
                    padding: const EdgeInsets.all(16.0),
                    child: Column(
                      children: [
                        Text(
                          'Total Earnings',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        Text(
                          'KES ${summary.total.toStringAsFixed(2)}',
                          style: Theme.of(context).textTheme.displaySmall,
                        ),
                        const Divider(height: 32),
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceAround,
                          children: [
                            _buildEarningsDetail(
                              'Trip Fares',
                              summary.tripEarnings,
                            ),
                            _buildEarningsDetail(
                              'Commissions',
                              summary.commissionEarnings,
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                SizedBox(
                  width: double.infinity,
                  child: ElevatedButton(
                    onPressed: () => _handlePayoutRequest(summary.total),
                    child: const Text('Request Payout'),
                  ),
                ),
                const SizedBox(height: 24),

                // Recent Transactions
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    Text(
                      'Recent Transactions',
                      style: Theme.of(context).textTheme.titleLarge,
                    ),
                    TextButton(
                      onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (context) =>
                                const WeeklyStatementsScreen(),
                          ),
                        );
                      },
                      child: const Text('View Statements'),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                ...earningsData.recentTransactions.map(
                  (tx) => ListTile(
                    leading: Icon(
                      tx.type == 'Trip Fare' ? Icons.local_taxi : Icons.group,
                    ),
                    title: Text(tx.description),
                    subtitle: Text(tx.type),
                    trailing: Text(
                      '${tx.amount >= 0 ? '+' : ''}KES ${tx.amount.toStringAsFixed(2)}',
                      style: const TextStyle(
                        color: Colors.green,
                        fontWeight: FontWeight.bold,
                      ),
                    ),
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _handlePayoutRequest(double amount) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Confirm Payout'),
        content: Text('Request a payout of KES ${amount.toStringAsFixed(2)}?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Confirm'),
          ),
        ],
      ),
    );

    if (confirmed == true) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Submitting your payout request...')),
      );
      try {
        await _earningsService.requestPayout(amount);
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Payout request submitted successfully!')),
        );
      } catch (e) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(e.toString().replaceFirst('Exception: ', '')),
            backgroundColor: Colors.redAccent,
          ),
        );
      }
    }
  }

  Widget _buildEarningsDetail(String title, double amount) {
    return Column(
      children: [
        Text(title, style: Theme.of(context).textTheme.bodySmall),
        Text(
          'KES ${amount.toStringAsFixed(2)}',
          style: Theme.of(context).textTheme.titleLarge,
        ),
      ],
    );
  }
}
