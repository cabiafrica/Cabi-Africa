import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:latlong2/latlong.dart';
import '../providers/auth_provider.dart';
import '../providers/providers.dart';
import '../theme/app_theme.dart';

class PassengerScheduledRide {
  final String id;
  final String tripCode;
  final String destination;
  final String pickupLocation;
  final DateTime scheduledTime;
  final String tier;
  final double fareKES;
  final String? assignedCaptain;
  final String? vehicleInfo;
  final double? rating;
  final String status;
  final String displayStatus;
  final String? flightNumber;

  const PassengerScheduledRide({
    required this.id,
    required this.tripCode,
    required this.destination,
    required this.pickupLocation,
    required this.scheduledTime,
    required this.tier,
    required this.fareKES,
    this.assignedCaptain,
    this.vehicleInfo,
    this.rating,
    this.status = 'SCHEDULED',
    this.displayStatus = 'AWAITING CAPTAIN',
    this.flightNumber,
  });

  factory PassengerScheduledRide.fromJson(Map<String, dynamic> json) {
    final rawTime = (json['scheduledAt'] ?? json['pickupTime'])?.toString();
    final parsed = rawTime != null ? DateTime.tryParse(rawTime)?.toLocal() : null;
    final rawStatus = (json['status'] ?? 'SCHEDULED').toString().toUpperCase();
    final captain = json['assignedCaptain']?.toString();
    final display = (json['displayStatus'] ??
            (rawStatus == 'SCHEDULED'
                ? (captain != null && captain.isNotEmpty
                    ? 'CAPTAIN ASSIGNED'
                    : 'AWAITING CAPTAIN')
                : rawStatus))
        .toString()
        .toUpperCase();

    return PassengerScheduledRide(
      id: (json['id'] ?? '').toString(),
      tripCode: (json['tripCode'] ?? json['id'] ?? '').toString(),
      destination: (json['dropoffLocation'] ?? json['destination'] ?? 'Destination').toString(),
      pickupLocation: (json['pickupLocation'] ?? 'Pickup Location').toString(),
      scheduledTime: parsed ?? DateTime.now().add(const Duration(hours: 1)),
      tier: (json['vehicleType'] ?? json['tier'] ?? 'STANDARD').toString().toUpperCase(),
      fareKES: ((json['fare'] ?? json['estimatedFare'] ?? 0) as num).toDouble(),
      assignedCaptain: (captain != null && captain.isNotEmpty) ? captain : null,
      vehicleInfo: json['vehicleInfo']?.toString(),
      rating: json['driverRating'] != null ? (json['driverRating'] as num).toDouble() : null,
      status: rawStatus,
      displayStatus: display,
      flightNumber: json['flightNumber']?.toString(),
    );
  }
}

class ScheduledRidesScreen extends ConsumerStatefulWidget {
  final bool openScheduleSheetOnLoad;
  final String? initialPickupAddress;
  final LatLng? initialPickupLocation;
  final String? initialDropoffAddress;
  final LatLng? initialDropoffLocation;

  const ScheduledRidesScreen({
    super.key,
    this.openScheduleSheetOnLoad = false,
    this.initialPickupAddress,
    this.initialPickupLocation,
    this.initialDropoffAddress,
    this.initialDropoffLocation,
  });

  @override
  ConsumerState<ScheduledRidesScreen> createState() => _ScheduledRidesScreenState();
}

class _ScheduledRidesScreenState extends ConsumerState<ScheduledRidesScreen>
    with SingleTickerProviderStateMixin {
  late TabController _tabController;
  List<PassengerScheduledRide> _upcomingRides = [];
  List<PassengerScheduledRide> _historyRides = [];
  bool _isLoading = true;
  String? _loadError;

  static const List<Map<String, dynamic>> _nairobiPresets = [
    {'label': 'JKIA Terminal 1A', 'lat': -1.3192, 'lng': 36.9278},
    {'label': 'Westlands / Sarit', 'lat': -1.2614, 'lng': 36.8019},
    {'label': 'Upper Hill', 'lat': -1.2994, 'lng': 36.8165},
    {'label': 'Kilimani', 'lat': -1.2921, 'lng': 36.7872},
    {'label': 'Nairobi CBD', 'lat': -1.2864, 'lng': 36.8172},
  ];

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 2, vsync: this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _syncAuthToken();
      _fetchScheduledRides();
      if (widget.openScheduleSheetOnLoad) {
        _openScheduleBottomSheet();
      }
    });
  }

  void _syncAuthToken() {
    final authState = ref.read(passengerAuthProvider);
    if (authState is Authenticated && authState.token.isNotEmpty) {
      ref.read(rideServiceProvider).setAuthToken(authState.token);
    }
  }

  Future<void> _fetchScheduledRides() async {
    setState(() {
      _isLoading = true;
      _loadError = null;
    });
    try {
      _syncAuthToken();
      final raw = await ref.read(rideServiceProvider).getScheduledRides();
      final parsed = raw.map(PassengerScheduledRide.fromJson).toList();
      final upcoming = parsed
          .where((r) =>
              r.status == 'SCHEDULED' ||
              r.status == 'REQUESTED' ||
              r.status == 'DRIVER_ASSIGNED' ||
              r.status == 'DRIVER_ARRIVED' ||
              r.status == 'IN_PROGRESS')
          .toList()
        ..sort((a, b) => a.scheduledTime.compareTo(b.scheduledTime));
      final history = parsed
          .where((r) => r.status == 'COMPLETED' || r.status == 'CANCELLED')
          .toList()
        ..sort((a, b) => b.scheduledTime.compareTo(a.scheduledTime));

      if (mounted) {
        setState(() {
          _upcomingRides = upcoming;
          _historyRides = history;
          _isLoading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _loadError = 'Unable to load scheduled trips right now.';
          _isLoading = false;
        });
      }
    }
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  String _formatDateTime(DateTime dt) {
    const months = [
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
      'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
    ];
    final hour = dt.hour > 12 ? dt.hour - 12 : (dt.hour == 0 ? 12 : dt.hour);
    final ampm = dt.hour >= 12 ? 'PM' : 'AM';
    final minuteStr = dt.minute.toString().padLeft(2, '0');
    return '${months[dt.month - 1]} ${dt.day}, $hour:$minuteStr $ampm';
  }

  Future<void> _openScheduleBottomSheet() async {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final pickupCtrl = TextEditingController(
      text: (widget.initialPickupAddress != null &&
              widget.initialPickupAddress!.trim().isNotEmpty)
          ? widget.initialPickupAddress
          : 'Current Location, Nairobi',
    );
    final dropoffCtrl = TextEditingController(
      text: widget.initialDropoffAddress ?? '',
    );
    final flightCtrl = TextEditingController();

    LatLng pickupCoords =
        widget.initialPickupLocation ?? const LatLng(-1.2864, 36.8172);
    LatLng dropoffCoords =
        widget.initialDropoffLocation ?? const LatLng(-1.3192, 36.9278);

    DateTime selectedDateTime = DateTime.now().add(const Duration(hours: 1, minutes: 15));
    String selectedTier = 'STANDARD';
    bool isSubmitting = false;
    String? formError;

    final created = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (modalCtx, setModalState) {
            final surface = isDark ? const Color(0xFF141416) : Colors.white;
            final fieldFill = isDark ? const Color(0xFF1A1A1D) : const Color(0xFFF6F3F2);
            final textPrimary = isDark ? Colors.white : AppTheme.porcelainTextPrimary;
            final textSecondary = isDark ? Colors.white60 : AppTheme.porcelainTextSecondary;
            final gold = isDark ? AppTheme.primaryColor : AppTheme.aurumBronze;

            Future<void> pickDate() async {
              final now = DateTime.now();
              final date = await showDatePicker(
                context: modalCtx,
                initialDate: selectedDateTime,
                firstDate: now,
                lastDate: now.add(const Duration(days: 30)),
              );
              if (date != null) {
                setModalState(() {
                  selectedDateTime = DateTime(
                    date.year,
                    date.month,
                    date.day,
                    selectedDateTime.hour,
                    selectedDateTime.minute,
                  );
                });
              }
            }

            Future<void> pickTime() async {
              final time = await showTimePicker(
                context: modalCtx,
                initialTime: TimeOfDay.fromDateTime(selectedDateTime),
              );
              if (time != null) {
                setModalState(() {
                  selectedDateTime = DateTime(
                    selectedDateTime.year,
                    selectedDateTime.month,
                    selectedDateTime.day,
                    time.hour,
                    time.minute,
                  );
                });
              }
            }

            InputDecoration fieldDec(String label, IconData icon, {String? hint}) {
              final radius = BorderRadius.circular(12);
              return InputDecoration(
                labelText: label,
                hintText: hint,
                labelStyle: AppTheme.inter(color: textSecondary, fontSize: 13),
                floatingLabelStyle: AppTheme.inter(
                    color: gold, fontSize: 12, fontWeight: FontWeight.w600),
                hintStyle: AppTheme.inter(
                    color: textSecondary.withValues(alpha: 0.45), fontSize: 13),
                prefixIcon: Icon(icon, color: textSecondary, size: 18),
                prefixIconConstraints: const BoxConstraints(minWidth: 40, minHeight: 40),
                filled: true,
                fillColor: fieldFill,
                contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 14),
                border: OutlineInputBorder(
                  borderRadius: radius,
                  borderSide: BorderSide(color: textSecondary.withValues(alpha: 0.2), width: 0.5),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: radius,
                  borderSide: BorderSide(color: textSecondary.withValues(alpha: 0.2), width: 0.5),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: radius,
                  borderSide: BorderSide(color: gold, width: 1.0),
                ),
              );
            }

            return Container(
              decoration: BoxDecoration(
                color: surface,
                borderRadius: const BorderRadius.vertical(top: Radius.circular(22)),
                border: Border(top: BorderSide(color: gold.withValues(alpha: 0.3), width: 0.5)),
              ),
              padding: EdgeInsets.only(
                left: 20,
                right: 20,
                top: 12,
                bottom: MediaQuery.of(modalCtx).viewInsets.bottom + 24,
              ),
              child: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Center(
                      child: Container(
                        width: 36,
                        height: 3.5,
                        margin: const EdgeInsets.only(bottom: 14),
                        decoration: BoxDecoration(
                          color: textSecondary.withValues(alpha: 0.3),
                          borderRadius: BorderRadius.circular(2),
                        ),
                      ),
                    ),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'SCHEDULE A TRIP',
                              style: AppTheme.inter(
                                color: gold,
                                fontWeight: FontWeight.w800,
                                fontSize: 14,
                                letterSpacing: 1.4,
                              ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              'Book 30 min to 30 days ahead • Upfront locked fare',
                              style: AppTheme.inter(color: textSecondary, fontSize: 11.5),
                            ),
                          ],
                        ),
                        IconButton(
                          icon: Icon(Icons.close_rounded, color: textSecondary, size: 20),
                          onPressed: () => Navigator.pop(modalCtx, false),
                        ),
                      ],
                    ),
                    const SizedBox(height: 14),
                    if (formError != null) ...[
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                        decoration: BoxDecoration(
                          color: AppTheme.errorRed.withValues(alpha: 0.08),
                          borderRadius: BorderRadius.circular(6),
                          border: Border.all(
                              color: AppTheme.errorRed.withValues(alpha: 0.35), width: 0.35),
                        ),
                        child: Text(
                          formError!,
                          style: AppTheme.inter(color: AppTheme.errorRed, fontSize: 12),
                          textAlign: TextAlign.center,
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                    TextField(
                      controller: pickupCtrl,
                      style: AppTheme.inter(color: textPrimary, fontSize: 14),
                      decoration: fieldDec('Pickup Location', Icons.my_location_rounded),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: dropoffCtrl,
                      style: AppTheme.inter(color: textPrimary, fontSize: 14),
                      decoration: fieldDec(
                        'Destination',
                        Icons.location_on_outlined,
                        hint: 'Where are you headed?',
                      ),
                    ),
                    const SizedBox(height: 8),
                    SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        children: _nairobiPresets.map((p) {
                          return Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: ActionChip(
                              label: Text(
                                p['label'] as String,
                                style: AppTheme.inter(
                                  fontSize: 11,
                                  fontWeight: FontWeight.w600,
                                  color: textPrimary,
                                ),
                              ),
                              backgroundColor: fieldFill,
                              side: BorderSide(
                                  color: gold.withValues(alpha: 0.25), width: 0.5),
                              onPressed: () {
                                setModalState(() {
                                  dropoffCtrl.text = p['label'] as String;
                                  dropoffCoords = LatLng(
                                    (p['lat'] as num).toDouble(),
                                    (p['lng'] as num).toDouble(),
                                  );
                                });
                              },
                            ),
                          );
                        }).toList(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: pickDate,
                            icon: Icon(Icons.calendar_today_rounded, size: 15, color: gold),
                            label: Text(
                              '${selectedDateTime.day}/${selectedDateTime.month}/${selectedDateTime.year}',
                              style: AppTheme.inter(
                                  color: textPrimary, fontSize: 13, fontWeight: FontWeight.w600),
                            ),
                            style: OutlinedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(vertical: 13),
                              side: BorderSide(color: textSecondary.withValues(alpha: 0.25), width: 0.35),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(5)),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: pickTime,
                            icon: Icon(Icons.access_time_rounded, size: 15, color: gold),
                            label: Text(
                              TimeOfDay.fromDateTime(selectedDateTime).format(modalCtx),
                              style: AppTheme.inter(
                                  color: textPrimary, fontSize: 13, fontWeight: FontWeight.w600),
                            ),
                            style: OutlinedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(vertical: 13),
                              side: BorderSide(color: textSecondary.withValues(alpha: 0.25), width: 0.35),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(5)),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        for (final item in const [
                          ('STANDARD', 'Standard'),
                          ('BODA', 'Bikes'),
                          ('PREMIUM', 'Comfort'),
                          ('XL', 'XL'),
                        ])
                          Expanded(
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: 3),
                              child: GestureDetector(
                                onTap: () => setModalState(() => selectedTier = item.$1),
                                child: Container(
                                  padding: const EdgeInsets.symmetric(vertical: 9),
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    color: selectedTier == item.$1
                                        ? gold.withValues(alpha: 0.18)
                                        : fieldFill,
                                    borderRadius: BorderRadius.circular(4),
                                    border: Border.all(
                                      color: selectedTier == item.$1
                                          ? gold
                                          : textSecondary.withValues(alpha: 0.18),
                                      width: selectedTier == item.$1 ? 0.5 : 0.35,
                                    ),
                                  ),
                                  child: Text(
                                    item.$2,
                                    style: AppTheme.inter(
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w700,
                                      color: selectedTier == item.$1 ? gold : textPrimary,
                                    ),
                                  ),
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: flightCtrl,
                      style: AppTheme.inter(color: textPrimary, fontSize: 14),
                      decoration: fieldDec(
                        'Flight Number (Optional)',
                        Icons.flight_takeoff_rounded,
                        hint: 'e.g. KQ 102',
                      ),
                    ),
                    const SizedBox(height: 16),
                    Container(
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(7),
                        gradient: const LinearGradient(
                          begin: Alignment.topLeft,
                          end: Alignment.bottomRight,
                          colors: [
                            Color(0xFFF3D27A),
                            Color(0xFFD4AF37),
                            Color(0xFFB89028),
                          ],
                        ),
                        border: Border.all(color: const Color(0x66FFF3C4), width: 0.6),
                      ),
                      child: ElevatedButton(
                        onPressed: isSubmitting
                            ? null
                            : () async {
                                final dest = dropoffCtrl.text.trim();
                                final pickup = pickupCtrl.text.trim();
                                if (dest.isEmpty) {
                                  setModalState(() => formError = 'Please enter a destination.');
                                  return;
                                }
                                final minTime =
                                    DateTime.now().add(const Duration(minutes: 29));
                                if (selectedDateTime.isBefore(minTime)) {
                                  setModalState(() => formError =
                                      'Pickup time must be at least 30 minutes from now.');
                                  return;
                                }
                                setModalState(() {
                                  isSubmitting = true;
                                  formError = null;
                                });
                                try {
                                  _syncAuthToken();
                                  await ref.read(rideServiceProvider).createScheduledRide(
                                        pickupLat: pickupCoords.latitude,
                                        pickupLng: pickupCoords.longitude,
                                        pickupAddress:
                                            pickup.isNotEmpty ? pickup : 'Current Location',
                                        dropoffLat: dropoffCoords.latitude,
                                        dropoffLng: dropoffCoords.longitude,
                                        dropoffAddress: dest,
                                        scheduledAt: selectedDateTime,
                                        vehicleType: selectedTier,
                                        flightNumber: flightCtrl.text.trim(),
                                      );
                                  if (modalCtx.mounted) Navigator.pop(modalCtx, true);
                                } catch (e) {
                                  setModalState(() {
                                    formError = e
                                        .toString()
                                        .replaceFirst(RegExp(r'^Exception:\s*'), '');
                                    isSubmitting = false;
                                  });
                                }
                              },
                        style: ElevatedButton.styleFrom(
                          backgroundColor: Colors.transparent,
                          disabledBackgroundColor: Colors.transparent,
                          shadowColor: Colors.transparent,
                          foregroundColor: const Color(0xFF0D0C0A),
                          padding: const EdgeInsets.symmetric(vertical: 15),
                          shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(7)),
                          elevation: 0,
                        ),
                        child: isSubmitting
                            ? const SizedBox(
                                height: 18,
                                width: 18,
                                child: CircularProgressIndicator(
                                    strokeWidth: 2, color: Color(0xFF0D0C0A)),
                              )
                            : Text(
                                'CONFIRM SCHEDULED RIDE',
                                style: AppTheme.inter(
                                  fontSize: 13,
                                  fontWeight: FontWeight.w800,
                                  letterSpacing: 1.6,
                                  color: const Color(0xFF0D0C0A),
                                ),
                              ),
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );

    if (created == true && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Trip scheduled! Your upfront fare is locked.'),
          backgroundColor: AppTheme.successGreen,
        ),
      );
      await _fetchScheduledRides();
    }
  }

  void _cancelRide(PassengerScheduledRide ride, {required bool isDark}) {
    final surfaceColor = isDark ? const Color(0xFF18181E) : AppTheme.porcelainSurface;
    final borderColor = isDark ? AppTheme.outlineGold : AppTheme.aurumBronze;
    final textPrimary = isDark ? Colors.white : AppTheme.porcelainTextPrimary;
    final textSecondary = isDark ? Colors.white70 : AppTheme.porcelainTextSecondary;
    final keepBtnColor = isDark ? Colors.white60 : AppTheme.porcelainTextSecondary;

    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: surfaceColor,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: BorderSide(color: borderColor, width: 0.5),
        ),
        title: Text(
          'Cancel Scheduled Ride?',
          style: AppTheme.outfit(color: textPrimary, fontWeight: FontWeight.w700),
        ),
        content: Text(
          'Cancel ride ${ride.tripCode} to ${ride.destination}? Free cancellation applies 60+ minutes before pickup.',
          style: AppTheme.inter(color: textSecondary, fontSize: 13),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: Text('Keep Ride', style: TextStyle(color: keepBtnColor)),
          ),
          ElevatedButton(
            onPressed: () async {
              Navigator.pop(ctx);
              try {
                _syncAuthToken();
                final result =
                    await ref.read(rideServiceProvider).cancelScheduledRide(ride.id);
                if (!mounted) return;
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(
                        (result['message'] ?? 'Reservation cancelled.').toString()),
                  ),
                );
                await _fetchScheduledRides();
              } catch (e) {
                if (!mounted) return;
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(
                        e.toString().replaceFirst(RegExp(r'^Exception:\s*'), '')),
                    backgroundColor: AppTheme.errorRed,
                  ),
                );
              }
            },
            style: ElevatedButton.styleFrom(backgroundColor: AppTheme.errorRed),
            child: const Text('Cancel Ride',
                style: TextStyle(color: Colors.white, fontWeight: FontWeight.bold)),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final gold = isDark ? AppTheme.primaryColor : AppTheme.aurumBronze;
    final canvasColor = isDark ? const Color(0xFF0D0D0E) : AppTheme.porcelainCanvas;
    final appBarColor = isDark ? const Color(0xFF121215) : AppTheme.porcelainSurface;
    final textPrimary = isDark ? Colors.white : AppTheme.porcelainTextPrimary;
    final bottomSheetColor = isDark ? const Color(0xFF121216) : AppTheme.porcelainSurface;
    final bottomBorderColor = isDark ? Colors.white12 : AppTheme.porcelainOutline;

    return Scaffold(
      backgroundColor: canvasColor,
      appBar: AppBar(
        backgroundColor: appBarColor,
        elevation: 0,
        leading: IconButton(
          icon: Icon(Icons.arrow_back_ios_new_rounded, color: textPrimary, size: 20),
          onPressed: () => Navigator.pop(context),
        ),
        title: Text(
          'Scheduled Trips',
          style: AppTheme.outfit(
            fontSize: 18,
            fontWeight: FontWeight.w700,
            color: textPrimary,
          ),
        ),
        actions: [
          IconButton(
            icon: Icon(Icons.refresh_rounded, color: gold, size: 20),
            onPressed: _fetchScheduledRides,
          ),
        ],
        bottom: TabBar(
          controller: _tabController,
          indicatorColor: gold,
          labelColor: gold,
          unselectedLabelColor:
              isDark ? Colors.white54 : AppTheme.porcelainTextSecondary,
          labelStyle: AppTheme.inter(fontSize: 13, fontWeight: FontWeight.w700),
          tabs: [
            Tab(text: 'Upcoming (${_upcomingRides.length})'),
            Tab(text: 'History (${_historyRides.length})'),
          ],
        ),
      ),
      body: _isLoading
          ? Center(child: CircularProgressIndicator(color: gold))
          : _loadError != null
              ? Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(_loadError!, style: AppTheme.inter(color: textPrimary)),
                      const SizedBox(height: 12),
                      OutlinedButton(
                        onPressed: _fetchScheduledRides,
                        child: const Text('Retry'),
                      ),
                    ],
                  ),
                )
              : TabBarView(
                  controller: _tabController,
                  children: [
                    RefreshIndicator(
                      onRefresh: _fetchScheduledRides,
                      color: gold,
                      child: _buildRidesList(_upcomingRides,
                          isUpcoming: true, isDark: isDark),
                    ),
                    RefreshIndicator(
                      onRefresh: _fetchScheduledRides,
                      color: gold,
                      child: _buildRidesList(_historyRides,
                          isUpcoming: false, isDark: isDark),
                    ),
                  ],
                ),
      bottomSheet: Container(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
        decoration: BoxDecoration(
          color: bottomSheetColor,
          border: Border(top: BorderSide(color: bottomBorderColor, width: 0.5)),
        ),
        child: Container(
          width: double.infinity,
          height: 50,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(7),
            gradient: const LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [
                Color(0xFFF3D27A),
                Color(0xFFD4AF37),
                Color(0xFFB89028),
              ],
            ),
            border: Border.all(color: const Color(0x66FFF3C4), width: 0.6),
          ),
          child: ElevatedButton.icon(
            onPressed: _openScheduleBottomSheet,
            style: ElevatedButton.styleFrom(
              backgroundColor: Colors.transparent,
              shadowColor: Colors.transparent,
              foregroundColor: const Color(0xFF0D0C0A),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(7),
              ),
              elevation: 0,
            ),
            icon: const Icon(Icons.calendar_month_rounded,
                size: 18, color: Color(0xFF0D0C0A)),
            label: Text(
              'SCHEDULE NEW RIDE',
              style: AppTheme.inter(
                fontSize: 13,
                fontWeight: FontWeight.w800,
                letterSpacing: 1.5,
                color: const Color(0xFF0D0C0A),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildRidesList(List<PassengerScheduledRide> rides,
      {required bool isUpcoming, required bool isDark}) {
    final textPrimary = isDark ? Colors.white : AppTheme.porcelainTextPrimary;
    final gold = isDark ? AppTheme.primaryColor : AppTheme.aurumBronze;

    if (rides.isEmpty) {
      return ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          SizedBox(height: MediaQuery.of(context).size.height * 0.22),
          Center(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(Icons.calendar_today_rounded,
                    size: 56,
                    color: isDark ? Colors.white24 : AppTheme.porcelainOutline),
                const SizedBox(height: 16),
                Text(
                  isUpcoming
                      ? 'No upcoming scheduled rides'
                      : 'No past scheduled rides',
                  style: AppTheme.outfit(
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                      color: isDark
                          ? Colors.white70
                          : AppTheme.porcelainTextSecondary),
                ),
                const SizedBox(height: 6),
                Text(
                  'Reserve a verified driver in advance with a locked fare',
                  style: AppTheme.inter(
                      fontSize: 12,
                      color:
                          isDark ? Colors.white38 : AppTheme.porcelainOutline),
                ),
              ],
            ),
          ),
        ],
      );
    }

    return ListView.builder(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 100),
      itemCount: rides.length,
      itemBuilder: (context, index) {
        final ride = rides[index];
        return _buildRideCard(ride,
            isUpcoming: isUpcoming,
            isDark: isDark,
            gold: gold,
            textPrimary: textPrimary);
      },
    );
  }

  Widget _buildRideCard(
    PassengerScheduledRide ride, {
    required bool isUpcoming,
    required bool isDark,
    required Color gold,
    required Color textPrimary,
  }) {
    final cardColor = isDark ? const Color(0xFF141418) : AppTheme.porcelainSurface;
    final cardBorderColor = isDark ? AppTheme.outlineGold : AppTheme.aurumBronze;
    final textSecondary =
        isDark ? Colors.white70 : AppTheme.porcelainTextSecondary;
    final dividerColor = isDark ? Colors.white24 : AppTheme.porcelainOutline;
    final captainCardColor =
        isDark ? const Color(0xFF1B1B22) : AppTheme.porcelainSurfaceContainer;
    final captainBorderColor =
        isDark ? Colors.white10 : AppTheme.porcelainOutline;
    final captainAvatarBg =
        isDark ? const Color(0xFF26262E) : AppTheme.porcelainSurfaceContainer;
    final fareLabel = isDark ? Colors.white38 : AppTheme.porcelainTextSecondary;

    final isAssigned =
        ride.displayStatus == 'CAPTAIN ASSIGNED' || ride.assignedCaptain != null;
    final statusBg = isAssigned
        ? AppTheme.successGreen.withValues(alpha: 0.15)
        : (isDark
            ? Colors.white.withValues(alpha: 0.08)
            : AppTheme.porcelainSurfaceContainer);
    final statusBorder = isAssigned
        ? AppTheme.successGreen.withValues(alpha: 0.4)
        : (isDark ? Colors.white12 : AppTheme.porcelainOutline);
    final statusText = isAssigned
        ? AppTheme.successGreen
        : (isDark ? Colors.white70 : AppTheme.porcelainTextSecondary);

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: cardColor,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: cardBorderColor, width: 0.5),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                children: [
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
                    decoration: BoxDecoration(
                      gradient: AppTheme.goldGradient,
                      borderRadius: BorderRadius.circular(6),
                    ),
                    child: Text(
                      ride.tier,
                      style: AppTheme.inter(
                        fontSize: 10,
                        fontWeight: FontWeight.w900,
                        color: Colors.black,
                        letterSpacing: 0.8,
                      ),
                    ),
                  ),
                  if (ride.flightNumber != null &&
                      ride.flightNumber!.isNotEmpty) ...[
                    const SizedBox(width: 8),
                    Text(
                      '✈ ${ride.flightNumber}',
                      style: AppTheme.inter(
                          fontSize: 11,
                          color: gold,
                          fontWeight: FontWeight.w600),
                    ),
                  ],
                ],
              ),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 9, vertical: 3.5),
                decoration: BoxDecoration(
                  color: statusBg,
                  borderRadius: BorderRadius.circular(6),
                  border: Border.all(color: statusBorder, width: 0.5),
                ),
                child: Text(
                  ride.displayStatus,
                  style: AppTheme.inter(
                    fontSize: 9.5,
                    fontWeight: FontWeight.w800,
                    color: statusText,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Icon(Icons.schedule_rounded, color: gold, size: 17),
              const SizedBox(width: 8),
              Text(
                _formatDateTime(ride.scheduledTime),
                style: AppTheme.outfit(
                  fontSize: 15.5,
                  fontWeight: FontWeight.w800,
                  color: textPrimary,
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Column(
                children: [
                  Container(
                    width: 7,
                    height: 7,
                    decoration: BoxDecoration(color: gold, shape: BoxShape.circle),
                  ),
                  Container(width: 1.5, height: 22, color: dividerColor),
                  Container(
                    width: 7,
                    height: 7,
                    decoration: const BoxDecoration(
                        color: AppTheme.successGreen, shape: BoxShape.circle),
                  ),
                ],
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      ride.pickupLocation,
                      style: AppTheme.inter(fontSize: 12, color: textSecondary),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 12),
                    Text(
                      ride.destination,
                      style: AppTheme.inter(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: textPrimary,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ),
              ),
            ],
          ),
          if (ride.assignedCaptain != null) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: captainCardColor,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: captainBorderColor, width: 0.5),
              ),
              child: Row(
                children: [
                  Container(
                    width: 34,
                    height: 34,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      border: Border.all(color: gold, width: 0.75),
                      color: captainAvatarBg,
                    ),
                    child: Icon(Icons.person_rounded, color: gold, size: 18),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          ride.assignedCaptain!,
                          style: AppTheme.outfit(
                            fontSize: 13,
                            fontWeight: FontWeight.w700,
                            color: textPrimary,
                          ),
                        ),
                        if (ride.vehicleInfo != null)
                          Text(
                            ride.vehicleInfo!,
                            style:
                                AppTheme.inter(fontSize: 11, color: textSecondary),
                          ),
                      ],
                    ),
                  ),
                  if (ride.rating != null)
                    Row(
                      children: [
                        Icon(Icons.star_rounded, color: gold, size: 14),
                        const SizedBox(width: 2),
                        Text(
                          ride.rating!.toStringAsFixed(1),
                          style: AppTheme.inter(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: gold,
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 12),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'LOCKED UPFRONT FARE',
                    style: AppTheme.inter(
                      fontSize: 9.5,
                      fontWeight: FontWeight.w700,
                      color: fareLabel,
                    ),
                  ),
                  Text(
                    'KES ${ride.fareKES.toStringAsFixed(0)}',
                    style: AppTheme.montserrat(
                      fontSize: 17,
                      fontWeight: FontWeight.w800,
                      color: gold,
                    ),
                  ),
                ],
              ),
              if (isUpcoming)
                OutlinedButton(
                  onPressed: () => _cancelRide(ride, isDark: isDark),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: AppTheme.errorRed,
                    side: const BorderSide(color: Color(0x66EF4444), width: 0.4),
                    padding:
                        const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                    minimumSize: Size.zero,
                    shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(4.5)),
                  ),
                  child: Text('Cancel',
                      style: AppTheme.inter(
                          fontSize: 12, fontWeight: FontWeight.w600)),
                ),
            ],
          ),
        ],
      ),
    );
  }
}
