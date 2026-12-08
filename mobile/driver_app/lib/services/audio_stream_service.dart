import 'package:flutter/foundation.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:web_socket_channel/web_socket_channel.dart';
import '../config/app_config.dart';

// A factory function for creating WebSocketChannels.
// This allows us to inject a mock during testing.
typedef WebSocketChannelFactory = WebSocketChannel Function(Uri uri);

class AudioStreamService {
  WebSocketChannel? _channel;
  WebSocketChannelFactory channelFactory = WebSocketChannel.connect;

  // Dependency for permission referencing to allow mocking
  Future<bool> Function() permissionRequester = () async {
    final status = await Permission.microphone.request();
    return status.isGranted;
  };

  Future<bool> startStreaming(String rideId) async {
    // 1. Request microphone permission
    if (!await permissionRequester()) {
      debugPrint("Microphone permission not granted.");
      return false;
    }

    // 2. Connect to the configured Cabi Africa SOS audio WebSocket (never external example.com)
    final wsUrl = Uri.parse(AppConfig.getSosSocketUrl(rideId));
    _channel = channelFactory(wsUrl);
    debugPrint("SOS audio channel connected for ride $rideId.");

    return true;
  }

  void stopStreaming() {
    _channel?.sink.close();
    debugPrint("Audio stream stopped.");
  }
}
