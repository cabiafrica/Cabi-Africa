import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import '../providers/providers.dart';
import '../theme/app_theme.dart';

class _DriverScheduledItem {
  final String id;
  final String tripCode;
  final DateTime scheduledAt;
  final String pickup;
  final String dropoff;
  final double fare;
  final double distanceKm;
  final int durationMin;
  final String vehicleType;
  final String passengerName;
  final String? flightNumber;
  final String status;

  const _DriverScheduledItem({
    required this.id,
    required this.tripCode,
    required this.scheduledAt,
    required this.pickup,
    required this.dropoff,
    required this.fare,
    required this.distanceKm,
    required this.durationMin,
    required this.vehicleType,
    required this.passengerName,
    this.flightNumber,
    required this.status,
  });

  factory _DriverScheduledItem.fromJson(Map<String, dynamic> json) {
    final rawTime = (json['scheduledAt'] ?? json['pickupTime'])?.toString();
    final parsed =
        rawTime != null ? DateTime.tryParse(rawTime)?.toLocal() : null;
    return _DriverScheduledItem(
      id: (json['id'] ?? '').toString(),
      tripCode: (json['tripCode'] ?? json['id'] ?? '').toString(),
      scheduledAt: parsed ?? DateTime.now().add(const Duration(hours: 1)),
      pickup: (json['pickupLocation'] ?? 'Pickup').toString(),
      dropoff: (json['dropoffLocation'] ?? 'Destination').toString(),
      fare: ((json['fare'] ?? json['estimatedFare'] ?? 0) as num).toDouble(),
      distanceKm: ((json['distanceKm'] ?? json['distance'] ?? 0) as num).toDouble(),
      durationMin: ((json['durationMinutes'] ?? json['duration'] ?? 15) as num).toInt(),
      vehicleType: (json['vehicleType'] ?? 'STANDARD').toString().toUpperCase(),
      passengerName: (json['passengerName'] ?? 'Passenger').toString(),
      flightNumber: json['flightNumber']?.toString(),
      status: (json['status'] ?? 'SCHEDULED').toString().toUpperCase(),
    );
  }
}

class ScheduledRidesScreen extends ConsumerStatefulWidget {
  const ScheduledRidesScreen({super.key});

  @override
  ConsumerState<ScheduledRidesScreen> createState() =>
      _ScheduledRidesScreenState();
}

class _ScheduledRidesScreenState extends ConsumerState<ScheduledRidesScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabController;
  List<_DriverScheduledItem> _available = [];
  List<_DriverScheduledItem> _mySchedule = [];
  bool _isLoading = true;
  String? _busyRideId;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadRides());
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  Future<void> _loadRides() async {
    setState(() => _isLoading = true);
    try {
      final rideService = ref.read(rideServiceProvider);
      final results = await Future.wait([
        rideService.getAvailableScheduledRides(),
        rideService.getMyScheduledRides(),
      ]);
      if (mounted) {
        setState(() {
          _available =
              results[0].map(_DriverScheduledItem.fromJson).toList();
          _mySchedule =
              results[1].map(_DriverScheduledItem.fromJson).toList();
          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() => _isLoading = false);
      }
    }
  }

  Future<void> _acceptRide(_DriverScheduledItem ride) async {
    setState(() => _busyRideId = ride.id);
    try {
      await ref.read(rideServiceProvider).acceptScheduledRide(ride.id);
      if (!mounted) return;
      _showToast('Scheduled ride claimed — added to My Schedule',
          const Color(0xFF10B981));
      await _loadRides();
      _tabController.animateTo(1);
    } catch (e) {
      if (!mounted) return;
      _showToast(
        e.toString().replaceFirst(RegExp(r'^Exception:\s*'), ''),
        AppTheme.errorRed,
      );
    } finally {
      if (mounted) setState(() => _busyRideId = null);
    }
  }

  Future<void> _releaseRide(_DriverScheduledItem ride) async {
    setState(() => _busyRideId = ride.id);
    try {
      await ref.read(rideServiceProvider).cancelScheduledRideByDriver(ride.id);
      if (!mounted) return;
      _showToast('Assignment released back to marketplace',
          const Color(0xFFF59E0B));
      await _loadRides();
    } catch (e) {
      if (!mounted) return;
      _showToast(
        e.toString().replaceFirst(RegExp(r'^Exception:\s*'), ''),
        AppTheme.errorRed,
      );
    } finally {
      if (mounted) setState(() => _busyRideId = null);
    }
  }

  void _showToast(String msg, Color color) {
    ScaffoldMessenger.of(context).clearSnackBars();
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(msg,
            style: GoogleFonts.inter(
                color: Colors.white,
                fontWeight: FontWeight.w500,
                fontSize: 13)),
        backgroundColor: color.withValues(alpha: 0.95),
        behavior: SnackBarBehavior.floating,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
    );
  }

  String _formatDateTime(DateTime dt) {
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
    ];
    final hour = dt.hour > 12 ? dt.hour - 12 : (dt.hour == 0 ? 12 : dt.hour);
    final ampm = dt.hour >= 12 ? 'PM' : 'AM';
    final min = dt.minute.toString().padLeft(2, '0');
    return '${months[dt.month - 1]} ${dt.day} • $hour:$min $ampm';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final canvas = isDark ? const Color(0xFF0D0D0E) : AppTheme.porcelainCanvas;
    final surface = isDark ? const Color(0xFF141416) : AppTheme.porcelainSurface;
    final gold = isDark ? AppTheme.primaryColor : AppTheme.aurumBronze;
    final textPrimary = isDark ? Colors.white : AppTheme.porcelainTextPrimary;

    return Scaffold(
      backgroundColor: canvas,
      appBar: AppBar(
        backgroundColor: surface,
        elevation: 0,
        title: Text(
          'Scheduled Trips',
          style: GoogleFonts.inter(
            color: textPrimary,
            fontSize: 17,
            fontWeight: FontWeight.w700,
          ),
        ),
        actions: [
          IconButton(
            icon: Icon(Icons.refresh_rounded, color: gold, size: 20),
            onPressed: _loadRides,
          ),
        ],
        bottom: TabBar(
          controller: _tabController,
          indicatorColor: gold,
          labelColor: gold,
          unselectedLabelColor:
              isDark ? Colors.white54 : AppTheme.porcelainTextSecondary,
          labelStyle:
              GoogleFonts.inter(fontSize: 13, fontWeight: FontWeight.w700),
          tabs: [
            Tab(text: 'Available (${_available.length})'),
            Tab(text: 'My Schedule (${_mySchedule.length})'),
          ],
        ),
      ),
      body: _isLoading
          ? Center(child: CircularProgressIndicator(color: gold))
          : TabBarView(
              controller: _tabController,
              children: [
                _buildList(_available, isMine: false, isDark: isDark),
                _buildList(_mySchedule, isMine: true, isDark: isDark),
              ],
            ),
    );
  }

  Widget _buildList(
    List<_DriverScheduledItem> rides, {
    required bool isMine,
    required bool isDark,
  }) {
    final gold = isDark ? AppTheme.primaryColor : AppTheme.aurumBronze;
    final textPrimary = isDark ? Colors.white : AppTheme.porcelainTextPrimary;
    final textMuted =
        isDark ? Colors.white54 : AppTheme.porcelainTextSecondary;

    if (rides.isEmpty) {
      return RefreshIndicator(
        onRefresh: _loadRides,
        color: gold,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            SizedBox(height: MediaQuery.of(context).size.height * 0.24),
            Center(
              child: Column(
                children: [
                  Icon(Icons.event_note_rounded,
                      size: 52, color: textMuted.withValues(alpha: 0.4)),
                  const SizedBox(height: 14),
                  Text(
                    isMine
                        ? 'No scheduled trips claimed yet'
                        : 'No upcoming scheduled rides available',
                    style: GoogleFonts.inter(
                      color: textPrimary,
                      fontSize: 15,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    isMine
                        ? 'Claim open bookings from the Available tab'
                        : 'Pull down to refresh for new passenger bookings',
                    style: GoogleFonts.inter(color: textMuted, fontSize: 12),
                  ),
                ],
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: _loadRides,
      color: gold,
      child: ListView.builder(
        padding: const EdgeInsets.all(16),
        itemCount: rides.length,
        itemBuilder: (context, i) =>
            _buildRideCard(rides[i], isMine: isMine, isDark: isDark),
      ),
    );
  }

  Widget _buildRideCard(
    _DriverScheduledItem ride, {
    required bool isMine,
    required bool isDark,
  }) {
    final card = isDark ? const Color(0xFF17171B) : Colors.white;
    final gold = isDark ? AppTheme.primaryColor : AppTheme.aurumBronze;
    final textPrimary = isDark ? Colors.white : AppTheme.porcelainTextPrimary;
    final textMuted =
        isDark ? Colors.white60 : AppTheme.porcelainTextSecondary;
    final isBusy = _busyRideId == ride.id;

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: card,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isMine
              ? const Color(0xFF10B981).withValues(alpha: 0.45)
              : gold.withValues(alpha: 0.30),
          width: 0.5,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Icon(Icons.schedule_rounded, size: 15, color: gold),
                  const SizedBox(width: 6),
                  Text(
                    _formatDateTime(ride.scheduledAt),
                    style: GoogleFonts.inter(
                      color: textPrimary,
                      fontSize: 13.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ],
              ),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: gold.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  ride.vehicleType,
                  style: GoogleFonts.inter(
                    color: gold,
                    fontSize: 10,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Icon(Icons.trip_origin, size: 13, color: gold),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  ride.pickup,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.inter(color: textMuted, fontSize: 12.5),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Row(
            children: [
              const Icon(Icons.location_on_rounded,
                  size: 14, color: Color(0xFF10B981)),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  ride.dropoff,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: GoogleFonts.inter(
                    color: textPrimary,
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'KES ${ride.fare.toStringAsFixed(0)}',
                    style: GoogleFonts.inter(
                      color: gold,
                      fontSize: 17,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  Text(
                    '${ride.distanceKm.toStringAsFixed(1)} km • ~${ride.durationMin} min'
                    '${ride.flightNumber != null && ride.flightNumber!.isNotEmpty ? ' • ✈ ${ride.flightNumber}' : ''}',
                    style: GoogleFonts.inter(color: textMuted, fontSize: 11),
                  ),
                ],
              ),
              if (isMine)
                OutlinedButton(
                  onPressed: isBusy ? null : () => _releaseRide(ride),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppTheme.errorRed,
                    side: BorderSide(
                        color: AppTheme.errorRed.withValues(alpha: 0.45),
                        width: 0.6),
                    shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(7)),
                  ),
                  child: isBusy
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : Text('Release',
                          style: GoogleFonts.inter(
                              fontSize: 12, fontWeight: FontWeight.w700)),
                )
              else
                Container(
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(7),
                    gradient: const LinearGradient(
                      colors: [Color(0xFFF3D27A), Color(0xFFD4AF37)],
                    ),
                  ),
                  child: ElevatedButton(
                    onPressed: isBusy ? null : () => _acceptRide(ride),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: Colors.transparent,
                      shadowColor: Colors.transparent,
                      foregroundColor: const Color(0xFF0D0C0A),
                      shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(7)),
                      padding: const EdgeInsets.symmetric(
                          horizontal: 14, vertical: 10),
                      elevation: 0,
                    ),
                    child: isBusy
                        ? const SizedBox(
                            width: 14,
                            height: 14,
                            child: CircularProgressIndicator(
                                strokeWidth: 2, color: Color(0xFF0D0C0A)),
                          )
                        : Text(
                            'ACCEPT',
                            style: GoogleFonts.inter(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 1.2,
                            ),
                          ),
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
