import 'dart:async';
import 'dart:convert';
import 'dart:ui';
import 'package:http/http.dart' as http;
import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:cabi_maps/cabi_maps.dart';
import 'package:latlong2/latlong.dart';
import 'package:passenger_app/theme/app_theme.dart';
import 'package:core_ui/core_ui.dart';

// Import Screens for Navigation
import 'ride_history_screen.dart';
import 'wallet_screen.dart';
import 'settings_screen.dart';
import 'help_center_screen.dart';
import 'search_screen.dart';
import 'food_checkout_screen.dart';
import 'delivery_screen.dart';
import 'user_dashboard_screen.dart';
import 'scheduled_rides_screen.dart';
import 'package:passenger_app/screens/menu_screen.dart';
import 'package:passenger_app/widgets/promotional_carousel.dart';
import 'package:passenger_app/widgets/profile_avatar_with_qr.dart';
import 'rate_driver_screen.dart';
// import 'login_screen.dart';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../providers/auth_provider.dart';
import '../providers/providers.dart';
import '../widgets/security_verification_modal.dart';
import '../widgets/sos_button.dart';
import '../widgets/in_app_call_modal.dart';
import '../widgets/trip_chat_modal.dart';
import '../services/trip_communication_service.dart';
import '../services/trip_tracking_socket_service.dart';
import '../services/push_notification_service.dart';
import '../services/audio_notification_service.dart';
import '../services/passenger_biometric_service.dart';
part 'home_screen_panels.dart';
part 'home_screen_logic.dart';

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

enum TripStatus {
  idle,
  selectingService,
  searching,
  driverFound,
  onTrip,
  arrived
}

class _HomeScreenState extends ConsumerState<HomeScreen>
    with WidgetsBindingObserver {
  LatLng? _pickupLocation;
  LatLng? _dropoffLocation;
  String? _selectedVehicleId;
  String? _selectedVehicleType; // STANDARD, PREMIUM, XL, BODA

  String _destination = "Where to?"; // Destination state
  String _pickupAddress = "Current Location"; // Pickup address state
  List<LatLng>? _roadRoute; // Dynamically fetched road trace
  List<AlternativeRoute>? _alternativeRoutes; // Up to 2 faint alternative routes
  List<TrafficSegment>? _trafficSegments; // Live color-coded traffic congestion segments
  CabiMapMarker? _routeHazardMarker; // Road closures / hazard indicator

  TripStatus _tripStatus = TripStatus.idle;
  int _arrivalDurationMinutes = 5;
  int _searchCountdownSeconds = 30;
  Timer? _searchCountdownTimer;

  CabiMapController? _mapController;
  bool _isFollowingLocation = true;
  bool _isPickingFromMap = false;
  StreamSubscription<Position>? _locationSubscription;

  Timer? _arrivalTimer;
  Timer? _tripTimer;
  double _tripProgressRatio = 0.0; // Dynamic route progress (turns covered segment grey)
  final double _currentFare = 0.0;
  double _distanceKm = 0.0;
  int _estimatedDurationMin = 0;
  Map<String, int> _serverTierPrices = {};
  String _selectedPaymentMethod = 'CASH';
  final int _tripDurationSeconds = 0;
  String? _currentRideId;
  Map<String, dynamic>? _currentRideData;
  Timer? _rideUpdateTimer;
  Timer? _nearbyDriversTimer;
  Timer? _autoSimTimer;
  final Map<String, LatLng> _prevNearbyDriverLocations = {};
  final Map<String, double> _nearbyDriverBearings = {};
  LatLng? _prevAssignedDriverLocation;
  LatLng? _liveDriverLocation;
  double _assignedDriverHeading = 0.0;
  String? _initializedCommTripId;
  StreamSubscription<Map<String, dynamic>>? _tripLocationSub;
  StreamSubscription<Map<String, dynamic>>? _tripStatusSub;
  StreamSubscription<Map<String, dynamic>>? _tripCancelledSub;
  StreamSubscription<void>? _tripReconnectSub;
  StreamSubscription<Map<String, dynamic>>? _tripPushSub;
  bool _isCancelling = false;
  bool _isFullScreenMap = false;
  bool _isForSomeone = false;
  String _recipientName = '';
  String _recipientPhone = '';
  String _recipientNotes = '';
  String? _intermediateStop;

  void _swapLocations() {
    setState(() {
      final prevPickupAddr = _pickupAddress;
      final prevDestAddr = _destination;
      if (prevDestAddr == "Where to?") return;
      _pickupAddress = prevDestAddr;
      _destination = prevPickupAddr;
      final prevPickupLoc = _pickupLocation;
      _pickupLocation = _dropoffLocation;
      _dropoffLocation = prevPickupLoc;
    });
  }

  void _exitFullScreenMap() {
    setState(() {
      _isFullScreenMap = false;
    });
  }

  LatLng _passengerLocation =
      const LatLng(-1.286389, 36.817223); // Default Westlands
  bool _isPromptingLocation = false;
  bool _isLoadingLocation = false;
  final List<Map<String, dynamic>> _vehicleTypes = [
    {
      'id': 'boda',
      'name': 'Cabi Boda',
      'color': Color(0xFFD97706), // Warm Terracotta Amber
      'tag': 'Speedy',
      'time': '3 min',
      'image': 'assets/images/boda.png',
      'icon': Icons.two_wheeler_rounded,
      'capacity': '1 Pax',
    },
    {
      'id': 'standard',
      'name': 'CabiGo',
      'color': Color(0xFF0D9488), // Petrol Teal / Sage
      'tag': 'Affordable',
      'time': '4 min',
      'image': 'assets/images/standard.png',
      'icon': Icons.directions_car_rounded,
      'capacity': '4 Pax',
    },
    {
      'id': 'comfort',
      'name': 'CabiX Comfort',
      'color': Color(0xFF2563EB), // Executive Steel Navy
      'tag': 'Executive',
      'time': '5 min',
      'image': 'assets/images/lite.png',
      'icon': Icons.airline_seat_recline_extra_rounded,
      'capacity': '4 Pax',
    },
    {
      'id': 'lux',
      'name': 'Executive Suite',
      'color': Color(0xFFD4AF37), // Presidential Champagne Gold
      'tag': 'VIP Captain',
      'time': '7 min',
      'image': 'assets/images/xl.png',
      'icon': Icons.local_taxi_rounded,
      'capacity': '4 Pax',
    },
  ];

  List<Map<String, dynamic>> _nearbyDrivers = [];
  final List<Map<String, dynamic>> _favouriteDestinations = [];
  final List<Map<String, dynamic>> _recentPlaces = [];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _selectedVehicleId = 'standard'; // 'standard' is default
    _selectedVehicleType = 'STANDARD'; // Default vehicle type
    TripCommunicationService.instance.addListener(_handlePassengerCommUpdates);
    _subscribeToTripSocket();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final authState = ref.read(passengerAuthProvider);
      if (authState is Authenticated) {
        PushNotificationService.instance.syncTokenWithBackend(authState.token);
      }
      _tripPushSub?.cancel();
      _tripPushSub = PushNotificationService.instance.onTripPush.listen((_) {
        if (mounted) _checkActiveRide();
      });
      _checkActiveRide();
      _initLocationTracking();
      _updateNearbyDrivers(); // Fetch nearby drivers on init
      _nearbyDriversTimer = Timer.periodic(const Duration(seconds: 10), (_) {
        if (mounted &&
            (_tripStatus == TripStatus.idle ||
                _tripStatus == TripStatus.selectingService ||
                _tripStatus == TripStatus.searching)) {
          _updateNearbyDrivers();
        }
      });
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    super.didChangeAppLifecycleState(state);
    if (state == AppLifecycleState.resumed && mounted) {
      _checkActiveRide();
    }
  }

  void _handlePassengerCommUpdates() {
    if (TripCommunicationService.instance.callState == VoipCallState.incomingRinging) {
      InAppCallModal.show(
        context,
        peerName: TripCommunicationService.instance.peerName,
        peerRole: 'DRIVER',
        peerVehicle: TripCommunicationService.instance.peerVehicle,
        isIncoming: true,
      );
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    TripCommunicationService.instance.removeListener(_handlePassengerCommUpdates);
    TripTrackingSocketService.instance.leaveTrip();
    _tripLocationSub?.cancel();
    _tripStatusSub?.cancel();
    _tripCancelledSub?.cancel();
    _tripReconnectSub?.cancel();
    _tripPushSub?.cancel();
    _searchCountdownTimer?.cancel();
    _rideUpdateTimer?.cancel();
    _nearbyDriversTimer?.cancel();
    _arrivalTimer?.cancel();
    _tripTimer?.cancel();
    _autoSimTimer?.cancel();
    _locationSubscription?.cancel();
    super.dispose();
  }

  void _updateState(VoidCallback fn) {
    if (mounted) {
      setState(fn);
    }
  }

  @override
  Widget build(BuildContext context) {
    debugPrint("HomeScreen: building widget tree...");
    const primaryColor = AppTheme.primaryColor;

    return Scaffold(
      extendBodyBehindAppBar: true,
      drawer: _buildDrawer(),
      body: Stack(
        children: [
          // 1. Full Screen Map
          CabiMap(
            initialCenter: _passengerLocation,
            initialZoom: 15.0,
            theme: Theme.of(context).brightness == Brightness.dark
                ? CabiMapTheme.dark
                : CabiMapTheme.light,
            markers: _getMarkers(),
            routePoints: _getRoute(),
            progressRatio: _tripProgressRatio,
            alternativeRoutes: _alternativeRoutes,
            trafficSegments: _trafficSegments,
            onSelectAlternativeRoute: (index) {
              if (_alternativeRoutes != null && index < _alternativeRoutes!.length) {
                setState(() {
                  final chosen = _alternativeRoutes![index];
                  final previous = _roadRoute;
                  _roadRoute = chosen.points;
                  if (previous != null) {
                    _alternativeRoutes![index] = AlternativeRoute(
                      points: previous,
                      label: 'Prior Route',
                      extraTime: '+2 min',
                    );
                  }
                });
              }
            },
            showUserLocation: true,
            onTap: _onMapTap,
            onMapCreated: (controller) {
              _mapController = controller;
            },
          ),

          // Central Pin overlay when picking from map
          if (_isPickingFromMap)
            IgnorePointer(
              child: Center(
                child: Container(
                  margin: const EdgeInsets.only(bottom: 40),
                  child: Icon(Icons.location_on,
                      size: 45, color: Colors.blue.shade700),
                ),
              ),
            ),

          // Confirm Button when picking from map (Recreated Metallic Gold CTA)
          if (_isPickingFromMap)
            Positioned(
              bottom: 40,
              left: 20,
              right: 20,
              child: Container(
                height: 52,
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
                  border: Border.all(
                    color: const Color(0xFFFFE59E).withValues(alpha: 0.55),
                    width: 0.5,
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: AppTheme.primaryColor.withValues(alpha: 0.36),
                      blurRadius: 14,
                      offset: const Offset(0, 4),
                    ),
                  ],
                ),
                child: ElevatedButton(
                  onPressed: () {
                    if (_mapController != null) {
                      final center = _mapController!.center;
                      setState(() {
                        _isPickingFromMap = false;
                        _destination = "Dropped Pin";
                        _dropoffLocation = center;
                        _pickupLocation ??= _passengerLocation;
                      });
                      _fetchRoadRoute();
                    }
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: Colors.transparent,
                    shadowColor: Colors.transparent,
                    foregroundColor: const Color(0xFF1C1400),
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(7)),
                  ),
                  child: Text(
                    "CONFIRM LOCATION",
                    style: AppTheme.inter(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 0.8,
                      color: const Color(0xFF1C1400),
                    ),
                  ),
                ),
              ),
            ),

          // 2. Top Left Header: Menu Button + Stitch Day/Night Dual-Theme Toggle Pill
          Positioned(
            top: MediaQuery.of(context).padding.top + 10,
            left: 16,
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                FloatingActionButton.small(
                  heroTag: 'menu_btn',
                  onPressed: () {
                    if (_isPickingFromMap) {
                      setState(() => _isPickingFromMap = false);
                      _navigateToSearch();
                    } else {
                      Navigator.push(
                        context,
                        MaterialPageRoute(builder: (context) => const MenuScreen()),
                      );
                    }
                  },
                  backgroundColor: Theme.of(context).brightness == Brightness.dark
                      ? AppTheme.surfaceContainerHigh
                      : Colors.white,
                  foregroundColor: Theme.of(context).brightness == Brightness.dark
                      ? AppTheme.primaryColor
                      : Colors.black,
                  elevation: 4,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(12),
                    side: BorderSide(
                      color: Theme.of(context).brightness == Brightness.dark
                          ? AppTheme.outlineGold
                          : AppTheme.porcelainOutline,
                    ),
                  ),
                  child: Icon(_isPickingFromMap ? Icons.arrow_back : Icons.menu),
                ),
              ],
            ),
          ),

          // 3. Top Right Profile (Replicating Driver App)
          Positioned(
            top: MediaQuery.of(context).padding.top + 10,
            right: 16,
            child: Column(
              children: [
                GestureDetector(
                  onTap: () {
                    Navigator.push(
                      context,
                      MaterialPageRoute(
                          builder: (context) => const UserDashboardScreen()),
                    );
                  },
                  child: Stack(
                    children: [
                      ProfileAvatarWithQr(
                        user: () {
                          final authState = ref.watch(passengerAuthProvider);
                          return authState is Authenticated ? authState.user : null;
                        }(),
                        radius: 20,
                        showQrIcon: false,
                        qrData: '',
                      ),
                      if (() {
                        final authState = ref.watch(passengerAuthProvider);
                        if (authState is Authenticated) {
                          return authState.user?['isIdentityVerified'] != true;
                        }
                        return true;
                      }())
                        Positioned(
                          right: 0,
                          top: 0,
                          child: Container(
                            padding: const EdgeInsets.all(4),
                            decoration: const BoxDecoration(
                              color: Colors.red,
                              shape: BoxShape.circle,
                            ),
                            constraints: const BoxConstraints(
                              minWidth: 10,
                              minHeight: 10,
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                if (!_isPickingFromMap) const SizedBox(height: 14),
                if (!_isPickingFromMap)
                  const SOSButton(size: 46),
                if (!_isPickingFromMap) const SizedBox(height: 14),
                if (!_isPickingFromMap)
                  FloatingActionButton.small(
                    heroTag: 'fullscreen_toggle_passenger',
                    onPressed: () {
                      setState(() {
                        _isFullScreenMap = !_isFullScreenMap;
                      });
                    },
                    backgroundColor: Theme.of(context).brightness == Brightness.dark
                        ? AppTheme.surfaceContainer
                        : Colors.white,
                    foregroundColor: _isFullScreenMap ? AppTheme.primaryColor : AppTheme.darkTextSecondary,
                    elevation: 2,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: BorderSide(
                        color: Theme.of(context).brightness == Brightness.dark
                            ? AppTheme.outlineBorder
                            : AppTheme.porcelainOutline,
                      ),
                    ),
                    tooltip: _isFullScreenMap ? "Exit Fullscreen" : "Full Screen Map",
                    child: Icon(
                      _isFullScreenMap ? Icons.fullscreen_exit_rounded : Icons.fullscreen_rounded,
                      size: 22,
                      color: _isFullScreenMap ? AppTheme.primaryColor : null,
                    ),
                  ),
                if (!_isPickingFromMap) const SizedBox(height: 14),
                if (!_isPickingFromMap)
                  FloatingActionButton.small(
                    heroTag: 'my_location_btn_passenger',
                    onPressed: () => _initLocationTracking(userInitiated: true),
                    backgroundColor: Theme.of(context).brightness == Brightness.dark
                        ? AppTheme.surfaceContainer
                        : Colors.white,
                    foregroundColor: AppTheme.primaryColor,
                    elevation: 2,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                      side: BorderSide(
                        color: Theme.of(context).brightness == Brightness.dark
                            ? AppTheme.outlineBorder
                            : AppTheme.porcelainOutline,
                      ),
                    ),
                    tooltip: "My Location",
                    child: _isLoadingLocation
                        ? const SizedBox(
                            width: 18,
                            height: 18,
                            child: CircularProgressIndicator(
                              strokeWidth: 2,
                              valueColor:
                                  AlwaysStoppedAnimation<Color>(AppTheme.primaryColor),
                            ),
                          )
                        : const Icon(Icons.my_location_rounded, size: 20, color: AppTheme.primaryColor),
                  ),
              ],
            ),
          ),

          // 3. Condition UI: Full Screen Mini Bar OR Booking Sheet OR Driver Arriving Panel OR On Trip Panel
          if (_isFullScreenMap)
            _buildFullScreenFloatingBar(primaryColor)
          else if (_tripStatus == TripStatus.idle && !_isPickingFromMap) ...[
            Positioned(
              top: MediaQuery.of(context).padding.top + 14,
              left: 72,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
                decoration: BoxDecoration(
                  color: (Theme.of(context).brightness == Brightness.dark
                          ? AppTheme.surfaceContainer
                          : Colors.white)
                      .withValues(alpha: 0.92),
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(color: AppTheme.outlineGold.withValues(alpha: 0.5), width: 0.8),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(Icons.bolt_rounded, size: 14, color: AppTheme.primaryColor),
                    const SizedBox(width: 4),
                    Text(
                      '1.2x Westlands Peak',
                      style: AppTheme.inter(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: Theme.of(context).brightness == Brightness.dark
                            ? AppTheme.primaryLight
                            : AppTheme.aurumBronze,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            _buildBookingSheet(primaryColor),
          ]
          else if (_tripStatus == TripStatus.selectingService)
            _buildServiceSelectionPanel(primaryColor)
          else if (_tripStatus == TripStatus.searching)
            _buildSearchingPanel(primaryColor)
          else if (_tripStatus == TripStatus.driverFound)
            _buildDriverArrivingPanel(primaryColor)
          else if (_tripStatus == TripStatus.onTrip ||
              _tripStatus == TripStatus.arrived)
            _buildTripInProgressPanel(primaryColor),
        ],
      ),
      bottomNavigationBar: (_tripStatus == TripStatus.idle &&
              !_isFullScreenMap &&
              !_isPickingFromMap)
          ? Container(
              decoration: BoxDecoration(
                color: Theme.of(context).brightness == Brightness.dark
                    ? AppTheme.obsidianCanvas
                    : AppTheme.porcelainCanvas,
                border: Border(
                  top: BorderSide(
                    color: Theme.of(context).brightness == Brightness.dark
                        ? AppTheme.outlineBorder
                        : AppTheme.porcelainOutline,
                  ),
                ),
              ),
              child: BottomNavigationBar(
                currentIndex: 0,
                type: BottomNavigationBarType.fixed,
                backgroundColor: Colors.transparent,
                elevation: 0,
                selectedItemColor: AppTheme.primaryColor,
                unselectedItemColor: Theme.of(context).brightness == Brightness.dark
                    ? AppTheme.warmStone
                    : AppTheme.porcelainTextSecondary,
                selectedLabelStyle: AppTheme.inter(fontSize: 11, fontWeight: FontWeight.w700),
                unselectedLabelStyle: AppTheme.inter(fontSize: 11, fontWeight: FontWeight.w500),
                onTap: (index) {
                  if (index == 1) {
                    Navigator.push(
                      context,
                      MaterialPageRoute(builder: (context) => const RideHistoryScreen()),
                    );
                  } else if (index == 2) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(content: Text('Safety Center • Cabi Secure PIN active')),
                    );
                  } else if (index == 3) {
                    Navigator.push(
                      context,
                      MaterialPageRoute(builder: (context) => const UserDashboardScreen()),
                    );
                  }
                },
                items: const [
                  BottomNavigationBarItem(
                    icon: Icon(Icons.directions_car_rounded),
                    label: 'Ride',
                  ),
                  BottomNavigationBarItem(
                    icon: Icon(Icons.schedule_rounded),
                    label: 'Activity',
                  ),
                  BottomNavigationBarItem(
                    icon: Icon(Icons.verified_user_rounded),
                    label: 'Safety',
                  ),
                  BottomNavigationBarItem(
                    icon: Icon(Icons.person_outline_rounded),
                    label: 'Account',
                  ),
                ],
              ),
            )
          : null,
    );
  }
}
