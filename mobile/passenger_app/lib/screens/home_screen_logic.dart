part of 'home_screen.dart';

extension _HomeScreenLogic on _HomeScreenState {
  Future<void> _initLocationTracking({bool userInitiated = false}) async {
    bool serviceEnabled = false;
    try {
      serviceEnabled = await Geolocator.isLocationServiceEnabled();
    } catch (_) {
      serviceEnabled = true;
    }

    if (!serviceEnabled) {
      if (mounted) {
        _showLocationPrompt(isServiceDisabled: true);
      }
      return;
    }

    LocationPermission permission = LocationPermission.denied;
    try {
      permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
        if (permission == LocationPermission.denied) {
          if (userInitiated && mounted) {
            _showLocationPrompt(isServiceDisabled: false, isPermissionDeniedForever: false);
          }
          return;
        }
      }
    } catch (e) {
      debugPrint("Error checking location permission: $e");
    }

    if (permission == LocationPermission.deniedForever) {
      if (mounted) {
        _showLocationPrompt(isServiceDisabled: false, isPermissionDeniedForever: true);
      }
      return;
    }

    // Both service and permission are ready! Fetch current high-accuracy position
    try {
      _updateState(() => _isLoadingLocation = true);
      final position = await Geolocator.getCurrentPosition(
        desiredAccuracy: LocationAccuracy.high,
        timeLimit: const Duration(seconds: 10),
      );

      if (mounted) {
        final currentCoords = LatLng(position.latitude, position.longitude);
        _updateState(() {
          _passengerLocation = currentCoords;
          _pickupLocation = currentCoords;
          _isLoadingLocation = false;
        });
        _centerMapOnLocation();
        _updateNearbyDrivers();

        // Automatically reverse geocode to set pickup address
        _reverseGeocodePickup(currentCoords);
      }
    } catch (e) {
      debugPrint("Error getting current location: $e");
      if (mounted) {
        _updateState(() => _isLoadingLocation = false);
      }
    }

    // Subscribe to continuous location updates
    _locationSubscription?.cancel();
    try {
      _locationSubscription = Geolocator.getPositionStream(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          distanceFilter: 10,
        ),
      ).listen((Position position) {
        if (mounted) {
          final updatedCoords = LatLng(position.latitude, position.longitude);
          _updateState(() {
            _passengerLocation = updatedCoords;
            if (_tripStatus == TripStatus.idle &&
                (_pickupAddress == 'Current Location' || _pickupAddress == 'Where to?' || _pickupAddress.isEmpty)) {
              _pickupLocation = updatedCoords;
            }
          });
          _updateNearbyDrivers();

          if (_isFollowingLocation) {
            _centerMapOnLocation();
          }
        }
      });
    } catch (e) {
      debugPrint("Location stream error: $e");
    }
  }

  Future<void> _reverseGeocodePickup(LatLng coords) async {
    try {
      final address = await GooglePlacesService().reverseGeocode(coords);
      if (address != null && address.isNotEmpty && mounted) {
        _updateState(() {
          final parts = address.split(',');
          if (parts.length > 2) {
            _pickupAddress = '${parts[0].trim()}, ${parts[1].trim()}';
          } else {
            _pickupAddress = address.trim();
          }
        });
      }
    } catch (e) {
      debugPrint("Reverse geocoding error: $e");
    }
  }

  Future<void> _showLocationPrompt({
    required bool isServiceDisabled,
    bool isPermissionDeniedForever = false,
  }) async {
    if (_isPromptingLocation || !mounted) return;
    _isPromptingLocation = true;

    final isDark = Theme.of(context).brightness == Brightness.dark;

    await showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (ctx) {
        return Container(
          padding: const EdgeInsets.fromLTRB(24, 16, 24, 32),
          decoration: BoxDecoration(
            color: isDark ? const Color(0xFF181818) : Colors.white,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(28)),
            border: Border.all(
              color: AppTheme.primaryColor.withValues(alpha: 0.5),
              width: 1.5,
            ),
            boxShadow: [
              BoxShadow(
                color: AppTheme.primaryColor.withValues(alpha: 0.2),
                blurRadius: 28,
                offset: const Offset(0, -4),
              ),
            ],
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              // Top indicator handle
              Container(
                width: 44,
                height: 5,
                margin: const EdgeInsets.only(bottom: 24),
                decoration: BoxDecoration(
                  color: isDark ? Colors.grey[700] : Colors.grey[300],
                  borderRadius: BorderRadius.circular(10),
                ),
              ),

              // Golden location icon with radiant glow
              Container(
                width: 76,
                height: 76,
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: AppTheme.primaryColor.withValues(alpha: 0.12),
                  border: Border.all(
                    color: AppTheme.primaryColor,
                    width: 2.2,
                  ),
                  boxShadow: [
                    BoxShadow(
                      color: AppTheme.primaryColor.withValues(alpha: 0.35),
                      blurRadius: 20,
                      spreadRadius: 2,
                    ),
                  ],
                ),
                child: const Icon(
                  Icons.my_location_rounded,
                  size: 38,
                  color: AppTheme.primaryColor,
                ),
              ),
              const SizedBox(height: 20),

              // Header
              Text(
                isServiceDisabled
                    ? "Enable Location Settings"
                    : (isPermissionDeniedForever
                        ? "Location Permission Needed"
                        : "Allow Location Access"),
                style: AppTheme.outfit(
                  fontSize: 20,
                  fontWeight: FontWeight.bold,
                  color: isDark ? Colors.white : Colors.black87,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 12),

              // Description
              Text(
                isServiceDisabled
                    ? "Please activate location settings on your device so Cabi Africa can automatically select your current pickup spot and calculate accurate ETAs."
                    : (isPermissionDeniedForever
                        ? "Location permission is disabled for Cabi Africa. Enable it in App Settings to allow automatic detection of your current location."
                        : "Enable location to automatically set your pickup spot and see available rides closest to you in real time."),
                style: AppTheme.outfit(
                  fontSize: 14,
                  fontWeight: FontWeight.w400,
                  color: isDark ? Colors.grey[400] : Colors.grey[600],
                  height: 1.45,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 26),

              // Golden Primary Button
              SizedBox(
                width: double.infinity,
                height: 52,
                child: ElevatedButton.icon(
                  onPressed: () async {
                    Navigator.of(ctx).pop();
                    if (isServiceDisabled) {
                      await Geolocator.openLocationSettings();
                    } else if (isPermissionDeniedForever) {
                      await Geolocator.openAppSettings();
                    } else {
                      await Geolocator.requestPermission();
                    }
                    if (mounted) {
                      Future.delayed(const Duration(milliseconds: 600), () {
                        _initLocationTracking(userInitiated: true);
                      });
                    }
                  },
                  icon: Icon(
                    isServiceDisabled ? Icons.location_on_rounded : Icons.settings_rounded,
                    color: Colors.black,
                    size: 20,
                  ),
                  label: Text(
                    isServiceDisabled
                        ? "Open Location Settings"
                        : (isPermissionDeniedForever ? "Open App Settings" : "Enable Location"),
                    style: AppTheme.outfit(
                      fontSize: 16,
                      fontWeight: FontWeight.bold,
                      color: Colors.black,
                    ),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppTheme.primaryColor,
                    foregroundColor: Colors.black,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                    ),
                    elevation: 6,
                    shadowColor: AppTheme.primaryColor.withValues(alpha: 0.5),
                  ),
                ),
              ),
              const SizedBox(height: 12),

              // Dismiss
              TextButton(
                onPressed: () => Navigator.of(ctx).pop(),
                child: Text(
                  "Enter Location Manually",
                  style: AppTheme.outfit(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: isDark ? Colors.grey[400] : Colors.grey[600],
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );

    _isPromptingLocation = false;
  }

  void _centerMapOnLocation() {
    _mapController?.animateCamera(
      _passengerLocation,
      zoom: 15.0,
    );
  }

  void _checkActiveRide() async {
    final authState = ref.read(passengerAuthProvider);
    String? userId;
    if (authState is Authenticated) {
      userId = authState.userId;
    }
    userId ??= '00000000-0000-0000-0000-000000000000';

    final rideService = ref.read(rideServiceProvider);
    final ride = await rideService.getCurrentRide(userId, 'PASSENGER');
    if (ride != null && mounted) {
      _updateState(() {
        _currentRideId = ride['id'];
        _updateTripStatusFromBackend(ride);
        _startRideUpdatePolling();
      });
    }
  }

  void _startRideUpdatePolling() {
    _rideUpdateTimer?.cancel();
    _rideUpdateTimer = Timer.periodic(const Duration(seconds: 5), (timer) {
      _pollRideUpdates();
    });
  }

  void _pollRideUpdates() async {
    if (_currentRideId == null) return;
    final authState = ref.read(passengerAuthProvider);
    String? userId;
    if (authState is Authenticated) {
      userId = authState.userId;
    }
    userId ??= '00000000-0000-0000-0000-000000000000';

    final rideService = ref.read(rideServiceProvider);
    final ride = await rideService.getCurrentRide(userId, 'PASSENGER');
    if (!mounted) return;
    if (ride != null) {
      _updateState(() {
        _updateTripStatusFromBackend(ride);
      });
    } else if (_currentRideId != null && _tripStatus != TripStatus.idle) {
      // Backend /rides/current only returns active rides; null means COMPLETED or CANCELLED
      if (_tripStatus == TripStatus.onTrip || _tripStatus == TripStatus.arrived) {
        double? resolvedFare = (_currentRideData?['fare'] as num?)?.toDouble();
        try {
          final history = await rideService.getRideHistory(userId);
          for (final item in history) {
            if (item.id == _currentRideId) {
              if (item.price > 0) resolvedFare = item.price;
              break;
            }
          }
        } catch (_) {}
        if (!mounted) return;
        _updateState(() {
          _updateTripStatusFromBackend({
            ...(_currentRideData ?? {}),
            'id': _currentRideId,
            'status': 'COMPLETED',
            if (resolvedFare != null && resolvedFare > 0) 'fare': resolvedFare,
          });
        });
      } else if (_tripStatus == TripStatus.searching || _tripStatus == TripStatus.driverFound) {
        _updateState(() {
          _updateTripStatusFromBackend({
            ...(_currentRideData ?? {}),
            'id': _currentRideId,
            'status': 'CANCELLED',
          });
        });
      }
    }
  }

  void _startSearchCountdown() {
    _searchCountdownTimer?.cancel();
    _searchCountdownSeconds = 30;
    _searchCountdownTimer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted || _tripStatus != TripStatus.searching) {
        timer.cancel();
        return;
      }
      _updateState(() {
        if (_searchCountdownSeconds > 1) {
          _searchCountdownSeconds--;
        } else {
          // Timer finished without finding driver -> auto-restart search wave
          _searchCountdownSeconds = 30;
          AudioNotificationService.instance.play('passenger_ready');
          debugPrint('[SEARCH] Wave search timer expired, auto-restarting 30s countdown...');
        }
      });
    });
  }

  // ignore: unused_element — wired to retry button in search panel
  void _retrySearchWave() {
    _updateState(() {
      _searchCountdownSeconds = 30;
    });
    _startSearchCountdown();
    AudioNotificationService.instance.play('passenger_ready');
    debugPrint('[SEARCH] Passenger manually tapped Retry to restart search wave.');
  }

  void _subscribeToTripSocket() {
    final socket = TripTrackingSocketService.instance;

    _tripLocationSub?.cancel();
    _tripLocationSub = socket.onLocationUpdate.listen((event) {
      if (!mounted) return;
      final eventTripId = event['tripId']?.toString();
      if (eventTripId != null &&
          eventTripId.isNotEmpty &&
          _currentRideId != null &&
          eventTripId != _currentRideId) {
        return;
      }
      final lat = (event['lat'] as num?)?.toDouble();
      final lng = (event['lng'] as num?)?.toDouble();
      if (lat == null || lng == null || (lat == 0 && lng == 0)) return;

      final livePos = LatLng(lat, lng);
      final rawHeading = (event['heading'] as num?)?.toDouble();
      final serverEta = (event['etaMinutes'] as num?)?.round();

      _updateState(() {
        if (rawHeading != null && rawHeading.isFinite && rawHeading >= 0) {
          _assignedDriverHeading = rawHeading;
        } else if (_prevAssignedDriverLocation != null &&
            (_prevAssignedDriverLocation!.latitude != livePos.latitude ||
                _prevAssignedDriverLocation!.longitude != livePos.longitude)) {
          _assignedDriverHeading =
              calculateBearingDegrees(_prevAssignedDriverLocation!, livePos);
        }
        _prevAssignedDriverLocation = livePos;
        _liveDriverLocation = livePos;

        if (serverEta != null && serverEta > 0) {
          _arrivalDurationMinutes = serverEta.clamp(1, 120);
        } else {
          _arrivalDurationMinutes = _computeEtaMinutesFrom(livePos);
        }

        if (_tripStatus == TripStatus.onTrip) {
          _updateRealTripProgress(livePos);
        }
      });
    });

    _tripStatusSub?.cancel();
    _tripStatusSub = socket.onStatusUpdate.listen((event) {
      if (!mounted) return;
      final eventTripId = (event['tripId'] ?? event['id'])?.toString();
      if (eventTripId != null &&
          eventTripId.isNotEmpty &&
          _currentRideId != null &&
          eventTripId != _currentRideId) {
        return;
      }
      final merged = <String, dynamic>{
        ...(_currentRideData ?? {}),
        ...event,
        if (eventTripId != null && eventTripId.isNotEmpty) 'id': eventTripId,
      };
      _updateState(() {
        _updateTripStatusFromBackend(merged);
      });
      // Pull full ride object if driver metadata wasn't in the socket status payload
      if (merged['driver'] == null && _currentRideId != null) {
        _pollRideUpdates();
      }
    });

    _tripCancelledSub?.cancel();
    _tripCancelledSub = socket.onRideCancelled.listen((event) {
      if (!mounted) return;
      final eventTripId = (event['tripId'] ?? event['id'])?.toString();
      if (eventTripId != null &&
          eventTripId.isNotEmpty &&
          _currentRideId != null &&
          eventTripId != _currentRideId) {
        return;
      }
      final reason = event['reason']?.toString() ?? '';
      _updateState(() {
        _updateTripStatusFromBackend({
          ...(_currentRideData ?? {}),
          if (_currentRideId != null) 'id': _currentRideId,
          'status': 'CANCELLED',
        });
      });
      if (mounted && reason.isNotEmpty) {
        final friendly = reason == 'NO_DRIVERS_AVAILABLE'
            ? 'No nearby drivers were available right now. Please try again shortly.'
            : 'Trip cancelled: $reason';
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(friendly),
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
    });

    _tripReconnectSub?.cancel();
    _tripReconnectSub = socket.onReconnect.listen((_) {
      if (!mounted) return;
      _checkActiveRide();
    });
  }

  int _computeEtaMinutesFrom(LatLng driverPos) {
    final target = _tripStatus == TripStatus.onTrip
        ? (_dropoffLocation ?? _passengerLocation)
        : (_pickupLocation ?? _passengerLocation);
    final meters = Geolocator.distanceBetween(
      driverPos.latitude,
      driverPos.longitude,
      target.latitude,
      target.longitude,
    );
    if (!meters.isFinite || meters <= 100) return 1;
    // Urban average ~24 km/h (~400 m/min)
    return (meters / 400.0).ceil().clamp(1, 120);
  }

  void _updateRealTripProgress(LatLng driverPos) {
    final route = _roadRoute;
    if (route == null || route.length < 2) return;
    int closestIdx = 0;
    double minDist = double.infinity;
    for (int i = 0; i < route.length; i++) {
      final dLat = route[i].latitude - driverPos.latitude;
      final dLng = route[i].longitude - driverPos.longitude;
      final sq = dLat * dLat + dLng * dLng;
      if (sq < minDist) {
        minDist = sq;
        closestIdx = i;
      }
    }
    final nextRatio = (closestIdx / (route.length - 1)).clamp(0.02, 0.98);
    if ((nextRatio - _tripProgressRatio).abs() >= 0.01) {
      _tripProgressRatio = nextRatio;
      _updateDynamicAlternativeRoutes();
    }
  }

  void _syncTripCommunication(Map<String, dynamic> ride) {
    final rideId = (ride['id'] ?? _currentRideId)?.toString();
    if (rideId == null || rideId.isEmpty || rideId == 'mock-ride-id') return;
    if (_initializedCommTripId == rideId) return;

    final authState = ref.read(passengerAuthProvider);
    final user = authState is Authenticated ? authState.user : null;
    final myName = (user?['fullName'] ??
            (user?['firstName'] != null
                ? '${user!['firstName']} ${user['lastName'] ?? ''}'.trim()
                : null) ??
            'Passenger')
        .toString();

    final driver = ride['driver'];
    final driverUser = driver is Map ? driver['user'] : null;
    final peerName = (driver is Map
            ? (driver['preferredPublicName'] ??
                driver['fullName'] ??
                (driverUser is Map ? driverUser['fullName'] : null))
            : null)
        ?.toString() ??
        'Your Driver';

    final rawVehicle = driver is Map
        ? (driver['vehicle'] ??
            (driver['vehicles'] is List && (driver['vehicles'] as List).isNotEmpty
                ? (driver['vehicles'] as List).first
                : driver['vehicles']))
        : null;
    String peerVehicle = 'Cabi Partner Vehicle';
    if (rawVehicle is Map) {
      final make = rawVehicle['make']?.toString() ?? '';
      final model = rawVehicle['model']?.toString() ?? '';
      final plate = rawVehicle['licensePlate']?.toString() ?? '';
      final namePart = '$make $model'.trim();
      if (namePart.isNotEmpty && plate.isNotEmpty) {
        peerVehicle = '$namePart • $plate';
      } else if (namePart.isNotEmpty) {
        peerVehicle = namePart;
      } else if (plate.isNotEmpty) {
        peerVehicle = plate;
      }
    }

    _initializedCommTripId = rideId;
    TripCommunicationService.instance.init(
      tripId: rideId,
      role: MessageRole.passenger,
      myName: myName,
      peerName: peerName,
      peerVehicle: peerVehicle,
    );
  }

  void _resetToIdle() {
    TripTrackingSocketService.instance.leaveTrip();
    _searchCountdownTimer?.cancel();
    _rideUpdateTimer?.cancel();
    _arrivalTimer?.cancel();
    _tripTimer?.cancel();
    _tripProgressRatio = 0.0;
    _tripStatus = TripStatus.idle;
    _roadRoute = null;
    _pickupLocation = null;
    _dropoffLocation = null;
    _destination = "Where to?";
    _pickupAddress = "Current Location";
    _currentRideId = null;
    _currentRideData = null;
    _liveDriverLocation = null;
    _prevAssignedDriverLocation = null;
    _initializedCommTripId = null;
    _isCancelling = false;
    _searchCountdownSeconds = 30;
    _mapController?.moveCamera(_passengerLocation, zoom: 15.0);
  }

  void _updateTripStatusFromBackend(Map<String, dynamic> ride) {
    _currentRideData = ride;
    final rideId = ride['id']?.toString();
    if (rideId != null && rideId.isNotEmpty) {
      _currentRideId = rideId;
    }

    // Hydrate pickup/dropoff coordinates & addresses for mid-trip app restart recovery
    final pickup = ride['pickupLocation'];
    if (pickup is Map) {
      final pLat = (pickup['lat'] as num?)?.toDouble();
      final pLng = (pickup['lng'] as num?)?.toDouble();
      if (pLat != null && pLng != null && (pLat != 0 || pLng != 0)) {
        _pickupLocation ??= LatLng(pLat, pLng);
      }
      final pAddr = pickup['address']?.toString();
      if (pAddr != null && pAddr.isNotEmpty && _pickupAddress == 'Current Location') {
        _pickupAddress = pAddr;
      }
    }
    final dropoff = ride['dropoffLocation'];
    if (dropoff is Map) {
      final dLat = (dropoff['lat'] as num?)?.toDouble();
      final dLng = (dropoff['lng'] as num?)?.toDouble();
      if (dLat != null && dLng != null && (dLat != 0 || dLng != 0)) {
        _dropoffLocation ??= LatLng(dLat, dLng);
      }
      final dAddr = dropoff['address']?.toString();
      if (dAddr != null && dAddr.isNotEmpty && _destination == 'Where to?') {
        _destination = dAddr;
      }
    }
    if (_pickupLocation != null &&
        _dropoffLocation != null &&
        (_roadRoute == null || _roadRoute!.isEmpty)) {
      _fetchRoadRoute();
    }

    // Extract latest driver location from REST payload if socket hasn't pushed a newer point
    final driverLoc = ride['driver'] is Map ? ride['driver']['currentLocation'] : null;
    if (driverLoc is Map && driverLoc['lat'] is num && driverLoc['lng'] is num) {
      final dLat = (driverLoc['lat'] as num).toDouble();
      final dLng = (driverLoc['lng'] as num).toDouble();
      if (dLat != 0 || dLng != 0) {
        _liveDriverLocation ??= LatLng(dLat, dLng);
      }
    }

    final status = ride['status']?.toString().toUpperCase();
    final hasAssignedDriver = ride['driverId'] != null || ride['driver'] != null;

    if (_currentRideId != null &&
        _currentRideId != 'mock-ride-id' &&
        status != 'COMPLETED' &&
        status != 'CANCELLED') {
      TripTrackingSocketService.instance.joinTrip(_currentRideId!);
    }

    if (status == 'REQUESTED' || status == 'MATCHING') {
      if (_tripStatus != TripStatus.searching) {
        _tripStatus = TripStatus.searching;
        _startSearchCountdown();
      }
    } else if ((status == 'DRIVER_ASSIGNED' || status == 'ACCEPTED') && hasAssignedDriver) {
      _searchCountdownTimer?.cancel();
      _syncTripCommunication(ride);
      if (_tripStatus != TripStatus.driverFound) {
        _tripStatus = TripStatus.driverFound;
        _arrivalDurationMinutes = _liveDriverLocation != null
            ? _computeEtaMinutesFrom(_liveDriverLocation!)
            : 5;
        AudioNotificationService.instance.play('driver_matched');
        _startArrivalTimer();
      }
    } else if (status == 'ARRIVED' || status == 'DRIVER_ARRIVED') {
      _searchCountdownTimer?.cancel();
      _syncTripCommunication(ride);
      if (_tripStatus != TripStatus.arrived) {
        _tripStatus = TripStatus.arrived;
        _arrivalDurationMinutes = 0;
        AudioNotificationService.instance.play('driver_arrived');
      }
    } else if (status == 'IN_PROGRESS') {
      _searchCountdownTimer?.cancel();
      _syncTripCommunication(ride);
      if (_tripStatus != TripStatus.onTrip) {
        _tripStatus = TripStatus.onTrip;
        if (_liveDriverLocation != null) {
          _arrivalDurationMinutes = _computeEtaMinutesFrom(_liveDriverLocation!);
          _updateRealTripProgress(_liveDriverLocation!);
        }
        AudioNotificationService.instance.play('trip_started');
        _startTripSimulation();
      }
    } else if (status == 'COMPLETED' || status == 'CANCELLED') {
      TripTrackingSocketService.instance.leaveTrip();
      if (_tripStatus != TripStatus.idle) {
        final completedRideId = _currentRideId ?? ride['id']?.toString() ?? '';
        final driverName = ride['driver']?['user']?['fullName']?.toString() ?? 'Your Driver';
        final wasCompleted = status == 'COMPLETED';

        AudioNotificationService.instance.play(wasCompleted ? 'trip_ended' : 'passenger_cancelled');

        if (wasCompleted && completedRideId.isNotEmpty && mounted) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => RateDriverScreen(
                    rideId: completedRideId,
                    driverName: driverName,
                    fare: (ride['fare'] as num?)?.toDouble() ?? 350.0,
                    destination: _destination,
                    vehicleInfo: (ride['driver']?['vehicle']?['model'] ?? 'Cabi Partner Vehicle').toString(),
                  ),
                ),
              ).then((_) {
                if (mounted) {
                  _updateState(() {
                    _resetToIdle();
                  });
                }
              });
            }
          });
        } else {
          _resetToIdle();
        }
      }
    }
  }

  void _selectVehicleCategory(String vehicleId, String vehicleType) {
    final targetCat = normalizeVehicleCategory(vehicleType);
    _updateState(() {
      _selectedVehicleId = vehicleId;
      _selectedVehicleType = vehicleType;
      // Immediately drop non-matching cached vehicles so the map only renders the selected service
      _nearbyDrivers = _nearbyDrivers.where((d) {
        final cat = normalizeVehicleCategory(
          (d['category'] ?? d['vehicleType'])?.toString(),
        );
        return cat == targetCat;
      }).toList();
    });
    _updateNearbyDrivers();
  }

  List<CabiMapMarker> _getMarkers() {
    final markers = <CabiMapMarker>[];
    final isSearching = _tripStatus == TripStatus.searching;
    final selectedCat = normalizeVehicleCategory(_selectedVehicleType);

    // Show radar on pickup if specified, otherwise on passenger live position
    final showPassengerRadar = isSearching && _pickupLocation == null;
    final showPickupRadar = isSearching && _pickupLocation != null;

    markers.add(CabiMapMarker.passenger(
      position: _passengerLocation,
      showRadar: showPassengerRadar,
      radiusKm: 5.0,
      radarLabel: 'FINDING NEARBY DRIVERS',
    ));

    // Only render nearby available vehicles matching the passenger's selected service
    final showNearbyPool = _tripStatus == TripStatus.idle ||
        _tripStatus == TripStatus.selectingService ||
        _tripStatus == TripStatus.searching;
    if (showNearbyPool) {
      for (var driver in _nearbyDrivers) {
        final rawCat = (driver['category'] ?? driver['vehicleType'])?.toString();
        final category = normalizeVehicleCategory(rawCat);
        if (category != selectedCat) continue;
        final bearing = (driver['bearing'] as num?)?.toDouble() ?? 0.0;
        markers.add(CabiMapMarker.driver(
          position: driver['location'] as LatLng,
          driverId: driver['id']?.toString() ?? 'driver',
          isOnline: true,
          bearing: bearing,
          isMoving: true,
          category: category,
        ));
      }
    }

    // Add specific assigned counterpart driver marker facing real heading/direction of travel
    if (_tripStatus == TripStatus.driverFound ||
        _tripStatus == TripStatus.arrived ||
        _tripStatus == TripStatus.onTrip) {
      final assignedCat = normalizeVehicleCategory(
        (_currentRideData?['driver']?['vehicles']?['type'] ??
                _currentRideData?['driver']?['vehicle']?['type'] ??
                _selectedVehicleType)
            ?.toString(),
      );
      final liveDriverLocMap = _currentRideData?['driver']?['currentLocation'];
      LatLng? livePos = _liveDriverLocation;
      double? backendHeading;
      if (livePos == null &&
          liveDriverLocMap is Map &&
          liveDriverLocMap['lat'] is num &&
          liveDriverLocMap['lng'] is num) {
        final lat = (liveDriverLocMap['lat'] as num).toDouble();
        final lng = (liveDriverLocMap['lng'] as num).toDouble();
        if (lat != 0 || lng != 0) {
          livePos = LatLng(lat, lng);
        }
      }
      if (liveDriverLocMap is Map && liveDriverLocMap['heading'] is num) {
        backendHeading = (liveDriverLocMap['heading'] as num).toDouble();
      }

      double bearing = _assignedDriverHeading;
      if (livePos != null) {
        if (_liveDriverLocation == null &&
            backendHeading != null &&
            backendHeading.isFinite) {
          bearing = backendHeading;
        } else if (_prevAssignedDriverLocation != null &&
            (_prevAssignedDriverLocation!.latitude != livePos.latitude ||
                _prevAssignedDriverLocation!.longitude != livePos.longitude)) {
          bearing = calculateBearingDegrees(_prevAssignedDriverLocation!, livePos);
        } else if (bearing == 0.0) {
          final target = _tripStatus == TripStatus.onTrip
              ? (_dropoffLocation ?? _passengerLocation)
              : (_pickupLocation ?? _passengerLocation);
          if (livePos.latitude != target.latitude || livePos.longitude != target.longitude) {
            bearing = calculateBearingDegrees(livePos, target);
          }
        }
        _prevAssignedDriverLocation = livePos;
        _assignedDriverHeading = bearing;
      } else if (_tripStatus == TripStatus.onTrip && _roadRoute != null && _roadRoute!.isNotEmpty) {
        final int splitIdx = (_roadRoute!.length * _tripProgressRatio).floor().clamp(0, _roadRoute!.length - 1);
        livePos = _roadRoute![splitIdx];
        if (splitIdx < _roadRoute!.length - 1) {
          bearing = calculateBearingDegrees(livePos, _roadRoute![splitIdx + 1]);
          _assignedDriverHeading = bearing;
        }
      } else {
        livePos = _pickupLocation ?? _passengerLocation;
        final target = _dropoffLocation ?? _passengerLocation;
        if (livePos.latitude != target.latitude || livePos.longitude != target.longitude) {
          bearing = calculateBearingDegrees(livePos, target);
        }
      }

      markers.add(CabiMapMarker.driver(
        position: livePos,
        driverId: 'assigned-driver',
        isOnline: true,
        bearing: bearing,
        isMoving: _tripStatus != TripStatus.arrived,
        category: assignedCat,
      ));
    }

    if (_pickupLocation != null) {
      markers.add(CabiMapMarker.pickup(
        position: _pickupLocation!,
        showRadar: showPickupRadar,
        radiusKm: 5.0,
        radarLabel: 'FINDING NEARBY DRIVERS',
      ));
    }
    if (_dropoffLocation != null) {
      markers.add(CabiMapMarker.dropoff(position: _dropoffLocation!));
    }
    if (_routeHazardMarker != null) {
      markers.add(_routeHazardMarker!);
    }
    return markers;
  }

  List<LatLng>? _getRoute() {
    if (_roadRoute != null && _roadRoute!.isNotEmpty) {
      return _roadRoute;
    }
    if (_pickupLocation != null && _dropoffLocation != null) {
      return [_pickupLocation!, _dropoffLocation!]; // fallback
    }
    return null;
  }

  Future<void> _fetchServerFareEstimates() async {
    final pickup = _pickupLocation ?? _passengerLocation;
    final dropoff = _dropoffLocation;
    if (dropoff == null) return;

    final estimateData = await ref.read(rideServiceProvider).estimateFares(
      pickupLat: pickup.latitude,
      pickupLng: pickup.longitude,
      dropoffLat: dropoff.latitude,
      dropoffLng: dropoff.longitude,
      pickupAddress: _pickupAddress,
      dropoffAddress: _destination,
    );
    if (estimateData == null || !mounted) return;

    final Map<String, int> updatedPrices = {};
    final estimates = estimateData['estimates'];
    if (estimates is List) {
      for (final item in estimates) {
        if (item is! Map) continue;
        final rawId = (item['id'] ?? '').toString().toLowerCase();
        final catKey = (item['categoryKey'] ?? '').toString().toUpperCase();
        final price = (item['price'] as num?)?.round();
        if (price == null || price <= 0) continue;

        if (catKey == 'BODA' || rawId.contains('boda')) {
          updatedPrices['boda'] = price;
        } else if (catKey == 'STANDARD' || rawId.contains('cabigo') || rawId == 'standard') {
          updatedPrices['standard'] = price;
        } else if (catKey == 'PREMIUM' || rawId.contains('exec') || rawId.contains('comfort') || rawId.contains('premium')) {
          updatedPrices['comfort'] = price;
          updatedPrices['lux'] = price;
        } else if (catKey == 'XL' || rawId.contains('xl')) {
          updatedPrices['xl'] = price;
          updatedPrices['lux'] = price;
        } else if (catKey == 'BASIC' || rawId.contains('basic')) {
          updatedPrices['lite'] = price;
        }
      }
    }

    final traj = estimateData['trajectory'];
    final distKm = (traj is Map ? (traj['distanceKm'] as num?)?.toDouble() : null);
    final durMin = (traj is Map ? (traj['durationMin'] as num?)?.round() : null);

    _updateState(() {
      if (updatedPrices.isNotEmpty) _serverTierPrices = updatedPrices;
      if (distKm != null && distKm > 0) _distanceKm = distKm;
      if (durMin != null && durMin > 0) _estimatedDurationMin = durMin;
    });
  }

  Future<void> _fetchRoadRoute() async {
    if (_pickupLocation == null || _dropoffLocation == null) return;
    _fetchServerFareEstimates();

    try {
      final uri = Uri.parse('https://router.project-osrm.org/route/v1/driving/'
          '${_pickupLocation!.longitude},${_pickupLocation!.latitude};'
          '${_dropoffLocation!.longitude},${_dropoffLocation!.latitude}'
          '?geometries=geojson&overview=full&alternatives=true');

      final response = await http.get(uri);
      if (response.statusCode == 200 && mounted) {
        final data = json.decode(response.body);
        if (data['routes'] != null && data['routes'].isNotEmpty) {
          final routesList = data['routes'] as List;
          final primaryCoords = (routesList[0]['geometry']['coordinates'] as List)
              .map((coord) => LatLng(coord[1], coord[0]))
              .toList();

          // Extract up to 2 alternative routes
          final alts = <AlternativeRoute>[];
          for (int i = 1; i < routesList.length && i <= 2; i++) {
            final altCoords = (routesList[i]['geometry']['coordinates'] as List)
                .map((coord) => LatLng(coord[1], coord[0]))
                .toList();
            final altSecs = (routesList[i]['duration'] ?? 0) as num;
            final primSecs = (routesList[0]['duration'] ?? 0) as num;
            final extraMin = ((altSecs - primSecs) / 60).round();
            alts.add(AlternativeRoute(
              points: altCoords,
              label: 'Route $i',
              extraTime: extraMin > 0 ? '+$extraMin min' : '+2 min',
            ));
          }

          // If OSRM returned single route, generate realistic arterial bypass alternatives
          if (alts.isEmpty && primaryCoords.length >= 4) {
            final alt1 = <LatLng>[];
            final alt2 = <LatLng>[];
            for (int i = 0; i < primaryCoords.length; i++) {
              final t = i / (primaryCoords.length - 1);
              final curve1 = 0.0035 * (1.0 - (2 * t - 1) * (2 * t - 1));
              final curve2 = -0.0035 * (1.0 - (2 * t - 1) * (2 * t - 1));
              alt1.add(LatLng(primaryCoords[i].latitude + curve1, primaryCoords[i].longitude + curve1 * 0.8));
              alt2.add(LatLng(primaryCoords[i].latitude + curve2, primaryCoords[i].longitude - curve2 * 0.6));
            }
            alts.add(AlternativeRoute(points: alt1, label: 'Via Ring Road', extraTime: '+3 min'));
            alts.add(AlternativeRoute(points: alt2, label: 'Via Expressway', extraTime: '+5 min'));
          }

          // Generate traffic segments across the primary route
          final segments = <TrafficSegment>[];
          CabiMapMarker? hazard;
          if (primaryCoords.length >= 6) {
            final p1 = (primaryCoords.length * 0.35).floor();
            final p2 = (primaryCoords.length * 0.65).floor();

            segments.add(TrafficSegment(
              points: primaryCoords.sublist(0, p1 + 1),
              status: TrafficStatus.clear,
            ));
            segments.add(TrafficSegment(
              points: primaryCoords.sublist(p1, p2 + 1),
              status: TrafficStatus.moderate,
            ));
            segments.add(TrafficSegment(
              points: primaryCoords.sublist(p2),
              status: TrafficStatus.clear,
            ));

            // Hazard warning at the congested arterial bottleneck
            final hazardMidPoint = primaryCoords[(p1 + p2) ~/ 2];
            hazard = CabiMapMarker.hazard(
              position: hazardMidPoint,
              title: 'Heavy Traffic Bottleneck',
              delayText: '+4m delay',
            );
          } else {
            segments.add(TrafficSegment(
              points: primaryCoords,
              status: TrafficStatus.clear,
            ));
          }

          _updateState(() {
            _roadRoute = primaryCoords;
            _alternativeRoutes = alts;
            _trafficSegments = segments;
            _routeHazardMarker = hazard;
          });
        }
      }
    } catch (e) {
      debugPrint("Error fetching road route: $e");
    }
  }

  void _onMapTap(LatLng position) {
    if (_tripStatus != TripStatus.idle) return; // Disable map tap during trip

    if (_pickupLocation == null) {
      _updateState(() {
        _pickupLocation = _passengerLocation;
        _dropoffLocation = position;
      });
      _fetchRoadRoute();
    } else {
      _updateState(() {
        _dropoffLocation = position;
      });
      _fetchRoadRoute();
    }
  }

  void _updateNearbyDrivers() async {
    final rideService = ref.read(rideServiceProvider);
    final requestedType = normalizeVehicleCategory(_selectedVehicleType);
    try {
      final drivers = await rideService.getNearbyDrivers(
        lat: _passengerLocation.latitude,
        lng: _passengerLocation.longitude,
        vehicleType: requestedType,
        maxDistanceKm: 5.0,
      );

      if (mounted) {
        // Discard stale response if user switched service category while request was in flight
        if (normalizeVehicleCategory(_selectedVehicleType) != requestedType) {
          return;
        }
        _updateState(() {
          _nearbyDrivers = drivers.map((d) {
            final id = (d['driverId'] ?? d['id'] ?? '').toString();
            final loc = d['location'];
            LatLng? position;
            double? locHeading;
            if (loc is LatLng) {
              position = loc;
            } else if (loc is Map && loc['lat'] is num && loc['lng'] is num) {
              position = LatLng(
                (loc['lat'] as num).toDouble(),
                (loc['lng'] as num).toDouble(),
              );
              if (loc['heading'] is num) {
                locHeading = (loc['heading'] as num).toDouble();
              }
            } else if (d['lat'] is num && d['lng'] is num) {
              position = LatLng(
                (d['lat'] as num).toDouble(),
                (d['lng'] as num).toDouble(),
              );
            }

            if (position == null ||
                (position.latitude == 0 && position.longitude == 0)) {
              return <String, dynamic>{'valid': false};
            }

            final rawHeading = d['heading'] ?? d['bearing'] ?? locHeading;
            double bearing = _nearbyDriverBearings[id] ?? 0.0;
            if (rawHeading is num && rawHeading.isFinite) {
              bearing = rawHeading.toDouble();
            } else {
              final prev = _prevNearbyDriverLocations[id];
              if (prev != null &&
                  (prev.latitude != position.latitude || prev.longitude != position.longitude)) {
                bearing = calculateBearingDegrees(prev, position);
              }
            }
            if (id.isNotEmpty) {
              _prevNearbyDriverLocations[id] = position;
              _nearbyDriverBearings[id] = bearing;
            }

            final cat = normalizeVehicleCategory(
              (d['vehicleType'] ?? requestedType)?.toString(),
            );

            return {
              'valid': true,
              'id': id,
              'location': position,
              'vehicleType': cat,
              'category': cat,
              'bearing': bearing,
            };
          }).where((d) => d['valid'] == true && d['category'] == requestedType).toList();
        });
      }
    } catch (e) {
      debugPrint('Error fetching nearby drivers: $e');
      if (mounted) {
        _updateState(() {
          _nearbyDrivers = [];
        });
      }
    }
  }

  void _startArrivalTimer() {
    // Wait for real driver status updates from backend instead of timer simulation
  }

  void _startTripSimulation() {
    // Route progress is now driven by real driver GPS updates on `/trip-tracking`
    _tripTimer?.cancel();
    if (_liveDriverLocation != null) {
      _updateRealTripProgress(_liveDriverLocation!);
    } else {
      _tripProgressRatio = 0.0;
    }
  }

  void _updateDynamicAlternativeRoutes() {
    if (_roadRoute == null || _roadRoute!.length < 4) return;
    final int splitIdx = (_roadRoute!.length * _tripProgressRatio).floor();
    if (splitIdx >= _roadRoute!.length - 2) return;

    final remaining = _roadRoute!.sublist(splitIdx);
    if (remaining.length < 3) return;

    final alt1 = <LatLng>[];
    final alt2 = <LatLng>[];
    for (int i = 0; i < remaining.length; i++) {
      final t = i / (remaining.length - 1);
      final curve1 = 0.0035 * (1.0 - (2 * t - 1) * (2 * t - 1));
      final curve2 = -0.0035 * (1.0 - (2 * t - 1) * (2 * t - 1));
      alt1.add(LatLng(remaining[i].latitude + curve1, remaining[i].longitude + curve1 * 0.8));
      alt2.add(LatLng(remaining[i].latitude + curve2, remaining[i].longitude - curve2 * 0.6));
    }
    _alternativeRoutes = [
      AlternativeRoute(points: alt1, label: 'Via Ring Road', extraTime: '+2 min'),
      AlternativeRoute(points: alt2, label: 'Via Expressway', extraTime: '+4 min'),
    ];
  }

  Future<void> _startSearchSimulation() async {
    final authState = ref.read(passengerAuthProvider);
    String? userId;
    if (authState is Authenticated) {
      userId = authState.userId;
    }

    // Use persistent guest ID for unauthenticated requests
    userId ??= '00000000-0000-0000-0000-000000000000';

    // 1. One-Time Identity & Passenger Biometric Gate (Configured on install)
    final isBiometricConfigured = await PassengerBiometricService.isConfigured();
    bool verified = isBiometricConfigured;
    VerificationMethod chosenMethod = isBiometricConfigured
        ? PassengerBiometricService.methodFromString(await PassengerBiometricService.getPreferredMethod())
        : VerificationMethod.face;

    if (!isBiometricConfigured) {
      final user = (authState is Authenticated) ? authState.user : null;
      final userPhone = user?['phone']?.toString();
      final userName = user?['firstName'] != null
          ? "${user?['firstName']} ${user?['lastName'] ?? ''}".trim()
          : user?['name']?.toString();

      if (!mounted) return;
      await showModalBottomSheet(
        context: context,
        isScrollControlled: true,
        backgroundColor: Colors.transparent,
        enableDrag: false,
        builder: (context) => SecurityVerificationModal(
          isFirstTimeSetup: true,
          onVerified: () => verified = true,
          onVerifiedDetails: (method, selfie) {
            verified = true;
            chosenMethod = method;
          },
          userPhone: userPhone,
          userName: userName,
        ),
      );
    }

    if (!verified) {
      _updateState(() {
        _tripStatus = TripStatus.idle;
      });
      return; 
    }

    _updateState(() {
      _tripStatus = TripStatus.searching;
    });
    _startSearchCountdown();
    AudioNotificationService.instance.play('passenger_ready');

    final searchCenter = _pickupLocation ?? _passengerLocation;
    _mapController?.moveCamera(searchCenter, zoom: 15.0);

    final methodCode = chosenMethod == VerificationMethod.face
        ? 'FACE_RECOGNITION'
        : (chosenMethod == VerificationMethod.fingerprint ? 'FINGERPRINT' : 'OTP');

    try {
      final rideService = ref.read(rideServiceProvider);
      final ride = await rideService.createRide(
        userId,
        {
          'lat': _pickupLocation?.latitude ?? _passengerLocation.latitude,
          'lng': _pickupLocation?.longitude ?? _passengerLocation.longitude,
          'address': _pickupAddress
        },
        {
          'lat': _dropoffLocation!.latitude,
          'lng': _dropoffLocation!.longitude,
          'address': _destination
        },
        vehicleType: _selectedVehicleType,
        isVerifiedPassenger: true,
        verificationMethod: methodCode,
        paymentMethod: _selectedPaymentMethod,
        fare: (_serverTierPrices[_selectedVehicleId ?? 'standard'] ?? 0).toDouble(),
      );

      if (ride['id'] != 'mock-ride-id') {
        if (mounted) {
          final createdId = ride['id']?.toString();
          _updateState(() {
            _currentRideId = createdId;
          });
          if (createdId != null && createdId.isNotEmpty) {
            TripTrackingSocketService.instance.joinTrip(createdId);
          }
          _startRideUpdatePolling();
        }
      }
    } catch (e) {
      debugPrint("Error requesting real ride: $e");
      if (mounted) {
        _searchCountdownTimer?.cancel();
        _updateState(() {
          _tripStatus = TripStatus.selectingService;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('Error requesting ride: $e')),
        );
      }
    }
  }

  Future<void> _cancelRideSearch() async {
    if (_isCancelling) return;
    _isCancelling = true;

    final rideIdToCancel = _currentRideId;

    // Immediately stop search countdown timer, socket room and polling
    TripTrackingSocketService.instance.leaveTrip();
    _searchCountdownTimer?.cancel();
    _rideUpdateTimer?.cancel();
    _arrivalTimer?.cancel();
    _tripTimer?.cancel();

    // Redirect to choose a service panel, preserving user's route, pickup & dropoff
    _updateState(() {
      _tripStatus = TripStatus.selectingService;
      _currentRideId = null;
      _currentRideData = null;
      _liveDriverLocation = null;
      _prevAssignedDriverLocation = null;
      _initializedCommTripId = null;
      _searchCountdownSeconds = 30;
    });

    // Re-center map to show the route between pickup and destination
    if (_pickupLocation != null && _dropoffLocation != null) {
      _mapController?.fitBounds(
        [_pickupLocation!, _dropoffLocation!],
        padding: 60.0,
      );
    } else {
      _mapController?.moveCamera(_pickupLocation ?? _passengerLocation, zoom: 15.0);
    }

    // Cancel on backend if ride was created
    if (rideIdToCancel != null && rideIdToCancel != 'mock-ride-id') {
      try {
        final rideService = ref.read(rideServiceProvider);
        await rideService.cancelRide(
          rideIdToCancel,
          reason: 'Passenger cancelled to choose a different service tier',
        );
      } catch (e) {
        debugPrint('Error notifying backend of ride cancellation: $e');
      }
    }

    _isCancelling = false;

    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: const Row(
            children: [
              Icon(Icons.swap_horiz_rounded, color: AppTheme.primaryLight, size: 20),
              SizedBox(width: 8),
              Expanded(
                child: Text(
                  'Driver search cancelled. Please choose another service tier.',
                  style: TextStyle(color: Colors.white),
                ),
              ),
            ],
          ),
          duration: const Duration(seconds: 3),
          backgroundColor: const Color(0xFF1E1E1E),
          behavior: SnackBarBehavior.floating,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        ),
      );
    }
  }


  Future<void> _navigateToSearch({bool isPickup = false}) async {
    final result = await Navigator.of(context).push(
      MaterialPageRoute(
        builder: (context) => SearchScreen(
          isPickup: isPickup,
          userLocation: _passengerLocation,
          currentAddress: isPickup ? _pickupAddress : _destination,
        ),
      ),
    );

    if (!mounted) return;

    if (result != null && result is Map<String, dynamic>) {
      if (result['type'] == 'map_picker') {
        _updateState(() {
          _isPickingFromMap = true;
          _isFollowingLocation = false;
        });
        return;
      }

      if (result['type'] == 'route') {
        final pickup = result['pickup'] as Map<String, dynamic>?;
        final dropoff = result['dropoff'] as Map<String, dynamic>?;

        _updateState(() {
          if (pickup != null) {
            _pickupAddress = pickup['name'] ?? _pickupAddress;
            _pickupLocation = LatLng(pickup['latitude'], pickup['longitude']);
          }
          if (dropoff != null) {
            _destination = dropoff['name'] ?? _destination;
            _dropoffLocation = LatLng(dropoff['latitude'], dropoff['longitude']);
            _tripStatus = TripStatus.selectingService;
          }
          _pickupLocation ??= _passengerLocation;
        });

        _fetchRoadRoute();
        if (_dropoffLocation != null) {
          _mapController?.moveCamera(_dropoffLocation!);
        }
        return;
      }

      final String locationName = result['name'];
      final double lat = result['latitude'];
      final double lng = result['longitude'];
      _updateState(() {
        if (isPickup) {
          _pickupAddress = locationName;
          _pickupLocation = LatLng(lat, lng);
        } else {
          _destination = locationName;
          _dropoffLocation = LatLng(lat, lng);
        }
        
        _pickupLocation ??= _passengerLocation;
        
        // Show service selection panel right after destination is set
        if (_dropoffLocation != null) {
          _tripStatus = TripStatus.selectingService;
        }
      });
      _fetchRoadRoute();

      // Center the map to show the selected location
      _mapController?.moveCamera(LatLng(lat, lng));
    }
  }

  void simulateTripFlowStep(String nextStep) {
    final mockRide = {
      'id': _currentRideId ?? 'ride-sim-101',
      'status': nextStep,
      'securityPin': '4892',
      'tripCode': 'CABI-982',
      'fare': 350.0,
      'driver': {
        'driverId': 'drv-001',
        'fullName': 'James Mwangi',
        'preferredPublicName': 'James Mwangi',
        'rating': '4.95',
        'totalTrips': 2410,
        'sacco': '2NK Sacco Verified',
        'phone': '+254 712 345 678',
        'profilePicture': 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150',
        'vehicle': {
          'model': 'Toyota Axio • Silver',
          'licensePlate': 'KDA 892J',
          'color': 'Silver',
        },
        'user': {
          'fullName': 'James Mwangi',
          'nickname': 'James',
        }
      }
    };
    _updateState(() {
      _updateTripStatusFromBackend(mockRide);
    });
  }

  void startAutoE2ESimulation() {
    _autoSimTimer?.cancel();
    _currentRideId = 'ride-sim-101';
    _updateState(() {
      _destination = "KICC, Harambee Avenue, Nairobi";
      _pickupAddress = "Westlands Commercial Centre";
      _tripStatus = TripStatus.searching;
      _searchCountdownSeconds = 30;
    });
    AudioNotificationService.instance.play('passenger_ready');

    int stage = 0;
    _autoSimTimer = Timer.periodic(const Duration(milliseconds: 3200), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      stage++;

      if (stage == 1) {
        // Stage 1: Driver Assigned (James Mwangi in Toyota Axio)
        simulateTripFlowStep('DRIVER_ASSIGNED');
      } else if (stage == 2) {
        // Stage 2: Driver Arrived at Pickup
        simulateTripFlowStep('DRIVER_ARRIVED');
      } else if (stage == 3) {
        // Stage 3: Trip In Progress (En Route to KICC)
        simulateTripFlowStep('IN_PROGRESS');
      } else if (stage == 4) {
        // Stage 4: Trip Completed -> Opens Rating Screen & PDF receipt
        timer.cancel();
        simulateTripFlowStep('COMPLETED');
      }
    });
  }

}
