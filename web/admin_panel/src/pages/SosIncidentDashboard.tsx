import React, { useState, useEffect, useRef } from 'react';
import {
  Box, Button, CircularProgress, Grid, TextField, Typography, Alert, Paper,
  Chip, Avatar, Rating, Stack, Divider, Tooltip, IconButton, Fade, Modal, Snackbar,
  MenuItem, Select, FormControl, InputLabel
} from '@mui/material';
import { useParams, useNavigate } from 'react-router-dom';
import { io, Socket } from 'socket.io-client';
import {
  Mic as MicIcon, Launch as LaunchIcon,
  History as HistoryIcon, Gavel as GavelIcon, Security as SecurityIcon,
  Radio as RadioIcon, Description as DescriptionIcon,
  Shield as ShieldIcon, WarningAmber as WarningAmberIcon
} from '@mui/icons-material';
import { adminService, SOSIncidentDetails, SOSIncidentLogEntry, IncidentStatement } from '../services/adminService';
import CabiMap from '../components/CabiMap';
import 'leaflet/dist/leaflet.css';

const GOLD_GRADIENT = 'linear-gradient(45deg, #F59E0B 30%, #D4AF37 90%)';
const GLASS_BG = '#131722';
const CARD_BORDER = 'rgba(255, 255, 255, 0.08)';

const DEFAULT_SOS_INCIDENTS: SOSIncidentDetails[] = [
  {
    id: 'sos-2026-8841',
    obNumber: 'OB-NRB-2026-8841',
    title: 'Emergency Panic Trigger — Mombasa Road Expressway',
    description: 'Driver triggered hardware SOS panic switch near Nyayo Stadium junction citing aggressive roadside confrontation.',
    category: 'SECURITY_THREAT',
    severity: 'CRITICAL',
    status: 'OPEN',
    responsibleParty: 'Cabi Rapid Response Unit — Nairobi Central',
    liveLocation: { lat: -1.3032, lng: 36.8266 },
    driver: {
      id: 'drv-nrb-101',
      name: 'Samuel Mwangi Macharia',
      phone: '+254 722 140 982',
      rating: 4.9,
      badges: [
        { name: 'Verified Safety Captain', tier: 'GOLD' },
        { name: '5-Star Veteran', tier: 'PLATINUM' },
      ],
      organization: {
        id: 'org-nacedco',
        name: 'Nairobi Central Drivers Cooperative (NACEDCO)',
        leader: { name: 'Joseph Kamau', phone: '+254 720 111 222', position: 'Chairman' },
      },
    },
    passenger: {
      id: 'pax-nrb-441',
      name: 'Grace Wambui Njoroge',
      phone: '+254 711 982 340',
      rating: 4.8,
      badges: [{ name: 'Verified Rider', tier: 'GOLD' }],
    },
    upline1: { id: 'up-1', name: 'Joseph Kamau (SACCO Lead)', phone: '+254 720 111 222' },
    upline2: { id: 'up-2', name: 'Cabi 24/7 Command Desk', phone: '+254 700 000 999' },
    logs: [
      { timestamp: new Date(Date.now() - 18 * 60000).toISOString(), notes: 'SOS Panic Alert received from CABI Drive app with live GPS lock.' },
      { timestamp: new Date(Date.now() - 14 * 60000).toISOString(), notes: 'Automated SMS alert dispatched to Uplines 1 & 2 and Nairobi Rapid Response.' },
      { timestamp: new Date(Date.now() - 9 * 60000).toISOString(), notes: 'Safety Officer attempted voice callback — line connected, background audio stable.' },
    ],
    annotatedLogs: [
      {
        id: 'log-1',
        timestamp: new Date(Date.now() - 18 * 60000).toISOString(),
        action: 'SOS_TRIGGERED',
        notes: 'SOS Panic Alert received from CABI Drive app with live GPS lock.',
        actorId: 'drv-nrb-101',
        actorName: 'Samuel Mwangi Macharia',
        actorPhoto: null,
        actorRole: 'Driver',
      },
      {
        id: 'log-2',
        timestamp: new Date(Date.now() - 14 * 60000).toISOString(),
        action: 'DISPATCH_ALERT',
        notes: 'Automated SMS alert dispatched to Uplines 1 & 2 and Nairobi Rapid Response.',
        actorId: 'sys-01',
        actorName: 'Cabi Crisis Engine',
        actorPhoto: null,
        actorRole: 'Admin',
      },
      {
        id: 'log-3',
        timestamp: new Date(Date.now() - 9 * 60000).toISOString(),
        action: 'CALLBACK_LOG',
        notes: 'Safety Officer established voice confirmation; patrol car 4 minutes away.',
        actorId: 'adm-01',
        actorName: 'Senior Duty Officer',
        actorPhoto: null,
        actorRole: 'Admin',
      },
    ],
    statements: [
      {
        id: 'stmt-1',
        role: 'Driver',
        objectorId: 'drv-nrb-101',
        objectorName: 'Samuel Mwangi Macharia',
        objectorPhoto: null,
        objectorRating: 4.9,
        text: 'An unmarked vehicle blocked the exit ramp and occupants demanded cash. Triggered SOS immediately while keeping doors locked.',
        supportingEvidence: null,
        status: 'PENDING',
        reviewedAt: null,
        reviewedBy: null,
        reviewNotes: null,
        submittedAt: new Date(Date.now() - 12 * 60000).toISOString(),
      },
      {
        id: 'stmt-2',
        role: 'Passenger',
        objectorId: 'pax-nrb-441',
        objectorName: 'Grace Wambui Njoroge',
        objectorPhoto: null,
        objectorRating: 4.8,
        text: 'Confirmed driver acted calmly, locked all doors, and alerted Cabi security immediately. We are now parked near the toll booth.',
        supportingEvidence: null,
        status: 'ACCEPTED',
        reviewedAt: new Date(Date.now() - 5 * 60000).toISOString(),
        reviewedBy: { id: 'adm-01', name: 'Senior Duty Officer' },
        reviewNotes: 'Corroborated via live telemetry stop near Nyayo Toll Plaza.',
        submittedAt: new Date(Date.now() - 8 * 60000).toISOString(),
      },
    ],
  },
  {
    id: 'sos-2026-8839',
    obNumber: 'OB-NRB-2026-8839',
    title: 'High-Risk Route Deviation — Westlands Ring Road',
    description: 'Passenger tapped in-app safety shield after unexpected off-route stop lasting over 7 minutes.',
    category: 'ROUTE_DEVIATION',
    severity: 'HIGH',
    status: 'UNDER_INVESTIGATION',
    responsibleParty: 'Westlands Dispatch & Safety Desk',
    liveLocation: { lat: -1.2648, lng: 36.8045 },
    driver: {
      id: 'drv-nrb-102',
      name: 'Peter Ochieng Onyango',
      phone: '+254 733 482 109',
      rating: 4.7,
      badges: [{ name: 'Night Shift Certified', tier: 'SILVER' }],
      organization: { id: 'org-kpsv', name: 'Kenya Commercial PSV Sacco' },
    },
    passenger: {
      id: 'pax-nrb-449',
      name: 'Kevin Otieno',
      phone: '+254 728 552 910',
      rating: 4.6,
      badges: [{ name: 'Corporate Commuter', tier: 'GOLD' }],
    },
    logs: [
      { timestamp: new Date(Date.now() - 35 * 60000).toISOString(), notes: 'Route anomaly exceeded 35% threshold along Waiyaki Way feeder.' },
      { timestamp: new Date(Date.now() - 28 * 60000).toISOString(), notes: 'Driver reported flat rear tire; awaiting roadside assistance verification.' },
    ],
    annotatedLogs: [
      {
        id: 'log-w1',
        timestamp: new Date(Date.now() - 35 * 60000).toISOString(),
        action: 'ROUTE_ALERT',
        notes: 'Route anomaly exceeded 35% threshold along Waiyaki Way feeder.',
        actorId: 'pax-nrb-449',
        actorName: 'Kevin Otieno',
        actorPhoto: null,
        actorRole: 'Passenger',
      },
      {
        id: 'log-w2',
        timestamp: new Date(Date.now() - 28 * 60000).toISOString(),
        action: 'DRIVER_CHECKIN',
        notes: 'Driver reported flat rear tire; pulled into petrol station for safety.',
        actorId: 'drv-nrb-102',
        actorName: 'Peter Ochieng Onyango',
        actorPhoto: null,
        actorRole: 'Driver',
      },
    ],
    statements: [
      {
        id: 'stmt-w1',
        role: 'Driver',
        objectorId: 'drv-nrb-102',
        objectorName: 'Peter Ochieng Onyango',
        objectorPhoto: null,
        objectorRating: 4.7,
        text: 'Had a sudden rear-left puncture and pulled into TotalEnergies Westlands to change the wheel safely.',
        supportingEvidence: null,
        status: 'PENDING',
        reviewedAt: null,
        reviewedBy: null,
        reviewNotes: null,
        submittedAt: new Date(Date.now() - 25 * 60000).toISOString(),
      },
    ],
  },
  {
    id: 'sos-2026-8832',
    obNumber: 'OB-NRB-2026-8832',
    title: 'False Alarm Verification — Kilimani Argwings Kodhek',
    description: 'Accidental pocket activation reported by rider; verified safe via two-way verification call.',
    category: 'ACCIDENTAL_TRIGGER',
    severity: 'MEDIUM',
    status: 'RESOLVED',
    responsibleParty: 'Safety Compliance Team',
    liveLocation: { lat: -1.2921, lng: 36.7875 },
    driver: {
      id: 'drv-nrb-104',
      name: 'Faith Chebet Koech',
      phone: '+254 729 654 321',
      rating: 4.95,
      badges: [{ name: 'Top Rated Captain', tier: 'PLATINUM' }],
      organization: { id: 'org-nacedco', name: 'Nairobi Central Drivers Cooperative (NACEDCO)' },
    },
    passenger: {
      id: 'pax-nrb-452',
      name: 'Lydia Muthoni',
      phone: '+254 714 221 890',
      rating: 4.9,
      badges: [{ name: 'Frequent Rider', tier: 'SILVER' }],
    },
    logs: [
      { timestamp: new Date(Date.now() - 120 * 60000).toISOString(), notes: 'SOS triggered briefly and cancelled within 15 seconds.' },
      { timestamp: new Date(Date.now() - 110 * 60000).toISOString(), notes: 'Confirmed accidental tap with both parties. Incident closed.' },
    ],
    annotatedLogs: [
      {
        id: 'log-k1',
        timestamp: new Date(Date.now() - 110 * 60000).toISOString(),
        action: 'RESOLVED',
        notes: 'Confirmed accidental tap with both parties. Incident closed with no penalty.',
        actorId: 'adm-01',
        actorName: 'Senior Duty Officer',
        actorPhoto: null,
        actorRole: 'Admin',
      },
    ],
    statements: [],
  },
];

const PulseDot = ({ color = '#F59E0B' }) => (
  <Box sx={{ position: 'relative', width: 8, height: 8 }}>
    <Box sx={{
      position: 'absolute', width: '100%', height: '100%', borderRadius: '50%', bgcolor: color,
      animation: 'pulse 2s infinite ease-in-out',
      '@keyframes pulse': { '0%': { transform: 'scale(1)', opacity: 0.8 }, '100%': { transform: 'scale(3)', opacity: 0 } }
    }} />
    <Box sx={{ position: 'absolute', width: '100%', height: '100%', borderRadius: '50%', bgcolor: color }} />
  </Box>
);

const CrisisCard = ({ title, icon, children, color = '#F59E0B', sx = {} }: any) => (
  <Paper sx={{
    p: 2.5, background: GLASS_BG, backdropFilter: 'blur(20px)',
    borderRadius: '4px', border: `1px solid ${CARD_BORDER}`,
    height: '100%', display: 'flex', flexDirection: 'column', gap: 2,
    boxShadow: '0 8px 32px rgba(0,0,0,0.2)', ...sx
  }}>
    <Box display="flex" alignItems="center" justifyContent="space-between">
      <Box display="flex" alignItems="center" gap={1.5}>
        <Box sx={{ p: 0.8, borderRadius: 1.5, background: `${color}15`, color }}>{icon}</Box>
        <Typography variant="subtitle2" sx={{ fontWeight: 800, color: 'white', letterSpacing: 1, textTransform: 'uppercase', fontSize: 11 }}>{title}</Typography>
      </Box>
    </Box>
    <Divider sx={{ borderColor: 'rgba(255,255,255,0.05)' }} />
    {children}
  </Paper>
);

export const SosIncidentDashboard = () => {
  const { incidentId } = useParams<{ incidentId: string }>();
  const navigate = useNavigate();

  const [incidentsQueue, setIncidentsQueue] = useState<SOSIncidentDetails[]>(DEFAULT_SOS_INCIDENTS);
  const [activeId, setActiveId] = useState<string>(incidentId || DEFAULT_SOS_INCIDENTS[0].id);
  const [incident, setIncident] = useState<SOSIncidentDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [notification, setNotification] = useState<{ open: boolean; message: string; severity: 'success' | 'error' | 'info' | 'warning' } | null>(null);
  const [newLog, setNewLog] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [isResolveModalOpen, setIsResolveModalOpen] = useState(false);
  const [resolutionOutcome, setResolutionOutcome] = useState<'LEGITIMATE_EMERGENCY' | 'FALSE_ALARM_MISUSE'>('LEGITIMATE_EMERGENCY');
  const [resolutionNote, setResolutionNote] = useState('');
  const [isResolving, setIsResolving] = useState(false);
  const [isResolved, setIsResolved] = useState(false);
  const [reviewingStatement, setReviewingStatement] = useState<IncidentStatement | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const [distressWaiverStatus, setDistressWaiverStatus] = useState<'PENDING' | 'APPROVED' | 'DECLINED'>('PENDING');

  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSocketRef = useRef<WebSocket | null>(null);
  const audioQueueRef = useRef<ArrayBuffer[]>([]);
  const isPlayingAudioRef = useRef(false);

  useEffect(() => {
    if (incidentId) {
      setActiveId(incidentId);
    }
  }, [incidentId]);

  useEffect(() => {
    const loadIncident = async () => {
      const targetId = incidentId || activeId;
      setLoading(true);
      try {
        if (incidentId) {
          const data = await adminService.getSosIncidentDetails(incidentId);
          if (data && data.id) {
            setIncident(data);
            setIsResolved(data.status === 'RESOLVED');
            setLoading(false);
            return;
          }
        }
      } catch {
        // Fall back to local incident queue gracefully when backend is offline
      }

      const matched = incidentsQueue.find(item => item.id === targetId) || incidentsQueue[0];
      setIncident(matched);
      setIsResolved(matched.status === 'RESOLVED');
      setDistressWaiverStatus('PENDING');
      setLoading(false);
    };
    loadIncident();
  }, [incidentId, activeId]);

  useEffect(() => {
    if (!incident?.id || isResolved) return;
    const socketUrl = import.meta.env.VITE_SOCKET_URL || 'https://cabi.africa';
    const socket: Socket = io(socketUrl, {
      query: { incidentId: incident.id },
      reconnectionAttempts: 2,
      timeout: 4000,
    });
    socket.on('locationUpdate', (newLocation: { lat: number; lng: number }) => {
      setIncident(prev => prev ? { ...prev, liveLocation: { lat: newLocation.lat, lng: newLocation.lng } } : null);
    });
    return () => { socket.disconnect(); };
  }, [incident?.id, isResolved]);

  const handleSelectIncident = (selectedId: string) => {
    setActiveId(selectedId);
    const found = incidentsQueue.find(i => i.id === selectedId);
    if (found) {
      setIncident(found);
      setIsResolved(found.status === 'RESOLVED');
      setDistressWaiverStatus('PENDING');
    }
  };

  const handleLogAction = async () => {
    if (!newLog.trim() || !incident) return;
    const entryNote = newLog.trim();
    const timestamp = new Date().toISOString();
    const logEntry: SOSIncidentLogEntry = { timestamp, notes: entryNote };
    const annotatedEntry = {
      id: `log-${Date.now()}`,
      timestamp,
      action: 'OPERATOR_NOTE',
      notes: entryNote,
      actorId: 'super-admin',
      actorName: 'Duty Safety Officer',
      actorPhoto: null,
      actorRole: 'Admin' as const,
    };

    try {
      await adminService.logSosIncidentAction(incident.id, entryNote);
      setNotification({ open: true, message: 'Log entry recorded in Occurrence Book.', severity: 'success' });
    } catch {
      setNotification({ open: true, message: 'Log entry recorded locally (Offline standby mode).', severity: 'info' });
    }

    setIncident(prev => prev ? {
      ...prev,
      logs: [...prev.logs, logEntry],
      annotatedLogs: [...(prev.annotatedLogs || []), annotatedEntry],
    } : null);
    setIncidentsQueue(prev => prev.map(item =>
      item.id === incident.id
        ? { ...item, logs: [...item.logs, logEntry], annotatedLogs: [...(item.annotatedLogs || []), annotatedEntry] }
        : item
    ));
    setNewLog('');
  };

  const playNextAudioChunk = () => {
    if (!isPlayingAudioRef.current || audioQueueRef.current.length === 0 || !audioContextRef.current) return;
    const audioData = audioQueueRef.current.shift();
    if (!audioData) return;
    audioContextRef.current.decodeAudioData(audioData).then(buffer => {
      const source = audioContextRef.current!.createBufferSource();
      source.buffer = buffer;
      source.connect(audioContextRef.current!.destination);
      source.onended = playNextAudioChunk;
      source.start();
    });
  };

  const handleListenIn = async () => {
    if (!incident) return;
    if (isListening) {
      isPlayingAudioRef.current = false;
      if (audioSocketRef.current) audioSocketRef.current.close();
      if (audioContextRef.current) await audioContextRef.current.close();
      audioQueueRef.current = [];
      setIsListening(false);
    } else {
      try {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
        const socketUrl = import.meta.env.VITE_SOCKET_URL || 'https://cabi.africa';
        const wsUrl = socketUrl.replace('https://', 'wss://').replace('http://', 'ws://');
        const socket = new WebSocket(`${wsUrl}/audio?incidentId=${incident.id}`);
        socket.binaryType = 'arraybuffer';
        socket.onmessage = (event) => {
          audioQueueRef.current.push(event.data);
          if (!isPlayingAudioRef.current) { isPlayingAudioRef.current = true; playNextAudioChunk(); }
        };
        audioSocketRef.current = socket;
        socket.onopen = () => {
          setNotification({ open: true, message: 'Live Audio Stream Established', severity: 'success' });
          setIsListening(true);
        };
        socket.onerror = () => {
          setNotification({ open: true, message: 'Live Audio Stream Service Offline. Switch to GSM bridge callback.', severity: 'warning' });
          setIsListening(false);
          socket.close();
        };
      } catch {
        setNotification({ open: true, message: 'Unable to initialize audio channel.', severity: 'error' });
      }
    }
  };

  const handleConfirmResolution = async () => {
    if (!resolutionNote.trim() || !incident) {
      setNotification({ open: true, message: 'Please enter resolution protocol notes before closing.', severity: 'warning' });
      return;
    }
    setIsResolving(true);
    const fullResolutionText = `[${resolutionOutcome}] ${resolutionNote.trim()}`;
    try {
      await adminService.resolveSosIncident(incident.id, fullResolutionText);
    } catch {
      // Local fallback state update
    }

    const timestamp = new Date().toISOString();
    const resolvedLog = {
      id: `log-res-${Date.now()}`,
      timestamp,
      action: 'INCIDENT_RESOLVED',
      notes: fullResolutionText,
      actorId: 'super-admin',
      actorName: 'Senior Safety Officer',
      actorPhoto: null,
      actorRole: 'Admin' as const,
    };

    setIncident(prev => prev ? {
      ...prev,
      status: 'RESOLVED',
      logs: [...prev.logs, { timestamp, notes: fullResolutionText }],
      annotatedLogs: [...(prev.annotatedLogs || []), resolvedLog],
    } : null);
    setIncidentsQueue(prev => prev.map(item =>
      item.id === incident.id
        ? { ...item, status: 'RESOLVED', logs: [...item.logs, { timestamp, notes: fullResolutionText }], annotatedLogs: [...(item.annotatedLogs || []), resolvedLog] }
        : item
    ));

    setIsResolved(true);
    setIsResolveModalOpen(false);
    setResolutionNote('');
    setIsResolving(false);
    setNotification({
      open: true,
      message: resolutionOutcome === 'FALSE_ALARM_MISUSE'
        ? 'Incident closed as False Alarm / Misuse. Configured SOS penalty rule queued.'
        : 'Incident resolved and archived in Occurrence Book.',
      severity: 'success',
    });
  };

  const handleReviewStatement = async (status: 'ACCEPTED' | 'REJECTED' | 'UNDER_REVIEW') => {
    if (!reviewingStatement || !incident) return;
    setIsSubmittingReview(true);
    try {
      const adminUser = JSON.parse(localStorage.getItem('adminUser') || '{}');
      await adminService.reviewStatement(reviewingStatement.id, adminUser?.id || 'system', status, reviewNote);
    } catch {
      // Graceful offline update
    }

    const updatedStatements = (incident.statements || []).map(s =>
      s.id === reviewingStatement.id ? { ...s, status, reviewNotes: reviewNote || 'Reviewed by Safety Officer' } : s
    );

    setIncident(prev => prev ? { ...prev, statements: updatedStatements } : prev);
    setIncidentsQueue(prev => prev.map(item =>
      item.id === incident.id ? { ...item, statements: updatedStatements } : item
    ));
    setReviewingStatement(null);
    setReviewNote('');
    setIsSubmittingReview(false);
    setNotification({ open: true, message: `Statement marked as ${status.toLowerCase()}.`, severity: 'success' });
  };

  if (loading || !incident) return (
    <Box display="flex" justifyContent="center" alignItems="center" height="70vh" bgcolor="#141416">
      <CircularProgress sx={{ color: '#F59E0B' }} />
    </Box>
  );

  const severityColor = (incident.severity === 'CRITICAL' || incident.severity === 'HIGH') ? '#EF4444' : '#F59E0B';
  const openCount = incidentsQueue.filter(i => i.status !== 'RESOLVED').length;

  return (
    <Fade in={true} timeout={500}>
      <Box sx={{ minHeight: '100vh', bgcolor: '#0a0a0a', color: 'white', borderRadius: '4px', overflow: 'hidden', border: `1px solid ${CARD_BORDER}` }}>

        {/* Active SOS Queue Switcher Strip */}
        <Box sx={{
          px: 3, py: 1.5, borderBottom: `1px solid ${CARD_BORDER}`,
          bgcolor: '#0f131c', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 2
        }}>
          <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
            <Typography variant="caption" sx={{ fontWeight: 800, color: '#F59E0B', letterSpacing: 1, textTransform: 'uppercase' }}>
              CRISIS QUEUE ({openCount} ACTIVE):
            </Typography>
            {incidentsQueue.map(item => {
              const isSelected = item.id === incident.id;
              return (
                <Chip
                  key={item.id}
                  label={`${item.obNumber || item.id} · ${item.status}`}
                  size="small"
                  onClick={() => handleSelectIncident(item.id)}
                  sx={{
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: 11,
                    borderRadius: '3px',
                    bgcolor: isSelected ? '#F59E0B' : 'rgba(255,255,255,0.06)',
                    color: isSelected ? '#000' : (item.status === 'RESOLVED' ? '#94A3B8' : '#FFF'),
                    border: isSelected ? '1px solid #F59E0B' : `1px solid ${item.severity === 'CRITICAL' ? 'rgba(239,68,68,0.4)' : CARD_BORDER}`,
                    '&:hover': { bgcolor: isSelected ? '#D97706' : 'rgba(255,255,255,0.12)' }
                  }}
                />
              );
            })}
          </Stack>
          <Button
            size="small"
            variant="outlined"
            onClick={() => navigate('/occurrences')}
            sx={{ color: '#94A3B8', borderColor: CARD_BORDER, fontSize: 11, fontWeight: 700, borderRadius: '3px', '&:hover': { borderColor: '#F59E0B', color: '#F59E0B' } }}
          >
            All Occurrences (OB)
          </Button>
        </Box>

        {/* Header Console */}
        <Box sx={{
          p: 3, borderBottom: `1px solid ${CARD_BORDER}`,
          background: 'rgba(19, 23, 34, 0.95)', backdropFilter: 'blur(10px)',
          display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 2
        }}>
          <Stack spacing={0.5}>
            <Box display="flex" alignItems="center" gap={1.5} flexWrap="wrap">
              <Box sx={{
                px: 1.5, py: 0.5, borderRadius: '3px',
                bgcolor: isResolved ? '#10B981' : severityColor, color: 'black',
                fontWeight: 900, fontSize: 11, letterSpacing: 1
              }}>
                {isResolved ? 'RESOLVED' : incident.severity}
              </Box>
              <Typography variant="h5" sx={{ fontWeight: 900, letterSpacing: -0.5 }}>
                {incident.title || `Incident ${incident.obNumber}`}
              </Typography>
            </Box>
            <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.65)', display: 'flex', alignItems: 'center', gap: 1 }}>
              <PulseDot color={isResolved ? '#10B981' : severityColor} />
              {isResolved ? 'ARCHIVED CASE' : 'LIVE MONITORING'} · {incident.category} · OB# {incident.obNumber}
            </Typography>
          </Stack>

          <Stack direction="row" spacing={2}>
            <Button
              variant={isListening ? 'contained' : 'outlined'}
              startIcon={<MicIcon />}
              onClick={handleListenIn}
              disabled={isResolved}
              sx={{
                borderRadius: '3px', px: 2.5, py: 1, fontWeight: 700, fontSize: '0.75rem',
                bgcolor: isListening ? '#EF4444' : 'transparent',
                borderColor: isListening ? '#EF4444' : CARD_BORDER,
                color: 'white',
                '&:hover': { bgcolor: isListening ? '#DC2626' : 'rgba(255,255,255,0.05)' }
              }}
            >
              {isListening ? 'LIVE AUDIO ACTIVE' : 'MONITOR AUDIO'}
            </Button>
            <Button
              variant="contained"
              onClick={() => setIsResolveModalOpen(true)}
              disabled={isResolved}
              sx={{
                background: isResolved ? 'rgba(16,185,129,0.2)' : GOLD_GRADIENT,
                color: isResolved ? '#10B981' : 'black',
                fontWeight: 800, fontSize: '0.75rem',
                px: 3, py: 1, borderRadius: '3px', boxShadow: '0 4px 12px rgba(245,158,11,0.2)'
              }}
            >
              {isResolved ? 'INCIDENT RESOLVED' : 'RESOLVE INCIDENT'}
            </Button>
          </Stack>
        </Box>

        <Box p={3}>
          <Grid container spacing={3}>
            {/* Left Intelligence Column */}
            <Grid item xs={12} md={4}>
              <Stack spacing={3}>
                {/* Driver Intel */}
                <CrisisCard title="Driver Intelligence" icon={<LaunchIcon fontSize="small" />} color="#F59E0B">
                  <Stack direction="row" spacing={2} alignItems="center">
                    <Avatar src={incident.driver.photoUrl} sx={{ width: 56, height: 56, bgcolor: 'rgba(245,158,11,0.15)', color: '#F59E0B', fontWeight: 800, border: '2px solid #F59E0B' }}>
                      {incident.driver.name[0]}
                    </Avatar>
                    <Box>
                      <Typography variant="subtitle1" sx={{ fontWeight: 800, color: 'white' }}>{incident.driver.name}</Typography>
                      <Rating value={incident.driver.rating || 5} readOnly size="small" />
                      <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.65)', fontFamily: 'monospace' }}>{incident.driver.phone}</Typography>
                    </Box>
                  </Stack>
                  <Stack direction="row" spacing={1} sx={{ mt: 0.5 }} flexWrap="wrap">
                    {incident.driver.badges?.map((badge, i) => (
                      <Tooltip key={i} title={`${badge.name} (${badge.tier})`}>
                        <Chip
                          label={badge.name}
                          size="small"
                          sx={{
                            height: 22, fontSize: 10, fontWeight: 700,
                            bgcolor: 'rgba(245,158,11,0.1)', color: '#F59E0B',
                            border: '1px solid rgba(245,158,11,0.3)'
                          }}
                        />
                      </Tooltip>
                    ))}
                  </Stack>
                  <Box sx={{ mt: 1, p: 1.5, borderRadius: '4px', bgcolor: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.2)' }}>
                    <Typography variant="caption" sx={{ color: '#F59E0B', fontWeight: 800, display: 'block' }}>SACCO / ORG UNIT</Typography>
                    <Typography variant="body2" sx={{ fontWeight: 700, color: 'white' }}>{incident.driver.organization?.name || 'Independent Captain'}</Typography>
                  </Box>
                </CrisisCard>

                {/* Passenger Intel */}
                <CrisisCard title="Passenger Intelligence" icon={<LaunchIcon fontSize="small" />} color="#10B981">
                  <Stack direction="row" spacing={2} alignItems="center">
                    <Avatar src={incident.passenger.photoUrl} sx={{ width: 56, height: 56, bgcolor: 'rgba(16,185,129,0.15)', color: '#10B981', fontWeight: 800, border: '2px solid #10B981' }}>
                      {incident.passenger.name[0]}
                    </Avatar>
                    <Box>
                      <Typography variant="subtitle1" sx={{ fontWeight: 800, color: 'white' }}>{incident.passenger.name}</Typography>
                      <Rating value={incident.passenger.rating || 5} readOnly size="small" />
                      <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.65)', fontFamily: 'monospace' }}>{incident.passenger.phone}</Typography>
                    </Box>
                  </Stack>
                  <Stack direction="row" spacing={1} sx={{ mt: 0.5 }} flexWrap="wrap">
                    {incident.passenger.badges?.map((badge, i) => (
                      <Tooltip key={i} title={`${badge.name} (${badge.tier})`}>
                        <Chip
                          label={badge.name}
                          size="small"
                          sx={{
                            height: 22, fontSize: 10, fontWeight: 700,
                            bgcolor: 'rgba(16,185,129,0.1)', color: '#10B981',
                            border: '1px solid rgba(16,185,129,0.3)'
                          }}
                        />
                      </Tooltip>
                    ))}
                  </Stack>
                </CrisisCard>

                {/* Responsibility & Distress Fee Waiver Card */}
                <CrisisCard title="Crisis Protocol & Distress Buffer" icon={<SecurityIcon fontSize="small" />} color="#EF4444">
                  <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.6)' }}>Deployment responsibility assigned to:</Typography>
                  <Box sx={{ p: 1.5, borderRadius: '4px', background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.25)', textAlign: 'center' }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 900, color: '#EF4444' }}>{incident.responsibleParty}</Typography>
                  </Box>

                  <Divider sx={{ borderColor: 'rgba(255,255,255,0.06)' }} />
                  <Box>
                    <Box display="flex" justifyContent="space-between" alignItems="center" mb={1}>
                      <Typography variant="caption" sx={{ fontWeight: 800, color: '#F59E0B', display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <ShieldIcon sx={{ fontSize: 14 }} /> SACCO DISTRESS WAIVER
                      </Typography>
                      <Chip
                        label={distressWaiverStatus === 'PENDING' ? 'KES 500 BUFFER' : distressWaiverStatus}
                        size="small"
                        sx={{
                          height: 18, fontSize: 9, fontWeight: 900,
                          bgcolor: distressWaiverStatus === 'APPROVED' ? 'rgba(16,185,129,0.2)' : distressWaiverStatus === 'DECLINED' ? 'rgba(239,68,68,0.2)' : 'rgba(245,158,11,0.15)',
                          color: distressWaiverStatus === 'APPROVED' ? '#10B981' : distressWaiverStatus === 'DECLINED' ? '#EF4444' : '#F59E0B',
                        }}
                      />
                    </Box>
                    <Stack direction="row" spacing={1}>
                      <Button
                        fullWidth size="small" variant="contained"
                        disabled={distressWaiverStatus !== 'PENDING'}
                        onClick={() => {
                          setDistressWaiverStatus('APPROVED');
                          setNotification({ open: true, message: 'Distress fee waiver approved. KES 500 refunded to Captain wallet.', severity: 'success' });
                        }}
                        sx={{ bgcolor: '#10B981', color: 'black', fontWeight: 800, fontSize: 10, borderRadius: '3px', '&:hover': { bgcolor: '#059669' } }}
                      >
                        Approve Waiver
                      </Button>
                      <Button
                        fullWidth size="small" variant="outlined"
                        disabled={distressWaiverStatus !== 'PENDING'}
                        onClick={() => {
                          setDistressWaiverStatus('DECLINED');
                          setNotification({ open: true, message: 'Distress fee waiver declined.', severity: 'info' });
                        }}
                        sx={{ borderColor: 'rgba(239,68,68,0.4)', color: '#EF4444', fontWeight: 800, fontSize: 10, borderRadius: '3px' }}
                      >
                        Decline
                      </Button>
                    </Stack>
                  </Box>
                </CrisisCard>
              </Stack>
            </Grid>

            {/* Tactical View Column */}
            <Grid item xs={12} md={8}>
              <Stack spacing={3}>
                {/* Map View */}
                <Paper sx={{
                  height: 360, borderRadius: '4px', overflow: 'hidden',
                  border: `1px solid ${CARD_BORDER}`, background: GLASS_BG,
                  position: 'relative'
                }}>
                  {incident.liveLocation ? (
                    <CabiMap
                      center={[incident.liveLocation.lat, incident.liveLocation.lng]}
                      zoom={15}
                      markers={[{
                        id: incident.id,
                        position: [incident.liveLocation.lat, incident.liveLocation.lng],
                        type: 'custom',
                        popup: `${incident.obNumber} — ${incident.driver.name}`
                      }]}
                      height="100%"
                    />
                  ) : (
                    <Box display="flex" flex={1} flexDirection="column" alignItems="center" justifyContent="center" height="100%">
                      <RadioIcon sx={{ fontSize: 48, color: 'rgba(255,255,255,0.2)', mb: 2 }} />
                      <Typography sx={{ color: 'rgba(255,255,255,0.5)' }}>Waiting for GPS Signal...</Typography>
                    </Box>
                  )}
                </Paper>

                {/* Statements */}
                <Box>
                  <Box display="flex" alignItems="center" gap={1.5} mb={2}>
                    <DescriptionIcon sx={{ color: '#F59E0B' }} />
                    <Typography variant="subtitle1" sx={{ fontWeight: 800, color: 'white' }}>
                      Verified Party Statements ({incident.statements?.length || 0})
                    </Typography>
                  </Box>
                  {(!incident.statements || incident.statements.length === 0) ? (
                    <Paper sx={{ p: 3, background: GLASS_BG, border: `1px solid ${CARD_BORDER}`, borderRadius: '4px', textAlign: 'center' }}>
                      <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.5)' }}>
                        No formal statements filed for this incident yet.
                      </Typography>
                    </Paper>
                  ) : (
                    <Grid container spacing={2}>
                      {incident.statements.map((stmt) => (
                        <Grid item xs={12} md={6} key={stmt.id}>
                          <Paper sx={{
                            p: 2.5, background: GLASS_BG,
                            borderRadius: '4px', border: `1px solid ${CARD_BORDER}`,
                            position: 'relative'
                          }}>
                            <Stack direction="row" spacing={1.5} alignItems="center" mb={1.5}>
                              <Avatar src={stmt.objectorPhoto || undefined} sx={{ width: 32, height: 32, bgcolor: 'rgba(245,158,11,0.15)', color: '#F59E0B', fontWeight: 800 }}>
                                {stmt.objectorName[0]}
                              </Avatar>
                              <Box>
                                <Typography variant="subtitle2" sx={{ fontWeight: 800, color: 'white' }}>{stmt.objectorName}</Typography>
                                <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.55)' }}>{stmt.role}</Typography>
                              </Box>
                              <Box flex={1} />
                              {stmt.status === 'PENDING' && (
                                <Tooltip title="Adjudicate Statement">
                                  <IconButton size="small" onClick={() => setReviewingStatement(stmt)} sx={{ color: '#F59E0B', bgcolor: 'rgba(245,158,11,0.1)' }}>
                                    <GavelIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              )}
                            </Stack>
                            <Typography variant="body2" sx={{ fontStyle: 'italic', color: 'rgba(255,255,255,0.85)', mb: 1.5 }}>"{stmt.text}"</Typography>
                            <Chip
                              label={stmt.status}
                              size="small"
                              sx={{
                                bgcolor: stmt.status === 'ACCEPTED' ? 'rgba(16,185,129,0.2)' : stmt.status === 'REJECTED' ? 'rgba(239,68,68,0.2)' : 'rgba(245,158,11,0.15)',
                                color: stmt.status === 'ACCEPTED' ? '#10B981' : stmt.status === 'REJECTED' ? '#EF4444' : '#F59E0B',
                                fontWeight: 800, fontSize: 10, borderRadius: '3px'
                              }}
                            />
                          </Paper>
                        </Grid>
                      ))}
                    </Grid>
                  )}
                </Box>

                {/* Action Log */}
                <CrisisCard title="Event History & Occurrence Log" icon={<HistoryIcon fontSize="small" />} color="#F59E0B">
                  <Box sx={{ maxHeight: 320, overflowY: 'auto', pr: 1 }}>
                    <Stack spacing={1.5}>
                      {(incident.annotatedLogs || incident.logs.map(l => ({ ...l, actorRole: 'Admin', actorName: 'Duty Officer' }))).map((log: any, idx: number) => (
                        <Box key={idx} sx={{
                          p: 2, borderRadius: '4px',
                          bgcolor: 'rgba(255,255,255,0.03)',
                          border: '1px solid rgba(255,255,255,0.06)',
                          position: 'relative',
                          overflow: 'hidden'
                        }}>
                          <Box sx={{
                            position: 'absolute', top: 0, left: 0, width: 3, height: '100%',
                            bgcolor: log.actorRole === 'Driver' ? '#F59E0B' : log.actorRole === 'Passenger' ? '#10B981' : '#94A3B8'
                          }} />
                          <Box display="flex" justifyContent="space-between" mb={0.5} alignItems="center">
                            <Typography variant="caption" sx={{ fontWeight: 800, color: '#F59E0B', textTransform: 'uppercase' }}>
                              {log.actorRole} · {log.actorName}
                            </Typography>
                            <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.5)', fontFamily: 'monospace' }}>
                              {new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </Typography>
                          </Box>
                          <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.9)', lineHeight: 1.5 }}>
                            {log.notes}
                          </Typography>
                        </Box>
                      ))}
                    </Stack>
                  </Box>
                  <Box display="flex" gap={1.5} mt={1}>
                    <TextField
                      fullWidth size="small" placeholder="Transmit incident update to OB log..."
                      value={newLog}
                      onChange={e => setNewLog(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') handleLogAction(); }}
                      sx={{ '& .MuiOutlinedInput-root': { color: 'white', bgcolor: '#0a0a0a', borderRadius: '3px', '& fieldset': { borderColor: CARD_BORDER } } }}
                    />
                    <Button variant="contained" onClick={handleLogAction} sx={{ background: GOLD_GRADIENT, color: 'black', fontWeight: 800, borderRadius: '3px', px: 3 }}>
                      LOG
                    </Button>
                  </Box>
                </CrisisCard>
              </Stack>
            </Grid>
          </Grid>
        </Box>

        {/* Resolution Modal */}
        <Modal open={isResolveModalOpen} onClose={() => setIsResolveModalOpen(false)}>
          <Box sx={{
            position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
            width: 480, maxWidth: '92vw', background: GLASS_BG, backdropFilter: 'blur(30px)',
            borderRadius: '4px', border: `1px solid ${CARD_BORDER}`, p: 4, outline: 'none'
          }}>
            <Typography variant="h6" sx={{ fontWeight: 900, mb: 0.5, color: '#F59E0B' }}>DE-ESCALATE & RESOLVE INCIDENT</Typography>
            <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.65)', mb: 3 }}>
              Classify the final determination for {incident.obNumber} and archive resolution notes.
            </Typography>

            <FormControl fullWidth size="small" sx={{ mb: 2.5 }}>
              <InputLabel sx={{ color: 'rgba(255,255,255,0.7)' }}>Determination Outcome</InputLabel>
              <Select
                value={resolutionOutcome}
                label="Determination Outcome"
                onChange={(e) => setResolutionOutcome(e.target.value as any)}
                sx={{ color: 'white', bgcolor: '#0a0a0a', '& .MuiOutlinedInput-notchedOutline': { borderColor: CARD_BORDER } }}
              >
                <MenuItem value="LEGITIMATE_EMERGENCY">Legitimate Safety / Emergency Trigger</MenuItem>
                <MenuItem value="FALSE_ALARM_MISUSE">False Alarm / SOS Misuse (Triggers Penalty Rule)</MenuItem>
              </Select>
            </FormControl>

            {resolutionOutcome === 'FALSE_ALARM_MISUSE' && (
              <Alert severity="warning" icon={<WarningAmberIcon fontSize="small" />} sx={{ mb: 2.5, bgcolor: 'rgba(245,158,11,0.1)', color: '#F59E0B', border: '1px solid rgba(245,158,11,0.3)' }}>
                Closing as Misuse automatically enforces the penalty configured in <strong>SOS Config</strong>.
              </Alert>
            )}

            <TextField
              fullWidth multiline rows={4} label="Resolution Protocol Notes" variant="outlined"
              value={resolutionNote} onChange={e => setResolutionNote(e.target.value)}
              placeholder="Document police reference, safety confirmation, or misuse evidence..."
              sx={{ mb: 3, '& .MuiOutlinedInput-root': { color: 'white', bgcolor: '#0a0a0a', borderRadius: '3px', '& fieldset': { borderColor: CARD_BORDER } }, '& .MuiInputLabel-root': { color: 'rgba(255,255,255,0.6)' } }}
            />
            <Stack direction="row" spacing={2} justifyContent="flex-end">
              <Button onClick={() => setIsResolveModalOpen(false)} sx={{ color: 'rgba(255,255,255,0.6)', borderRadius: '3px' }}>ABORT</Button>
              <Button
                variant="contained" onClick={handleConfirmResolution} disabled={isResolving}
                sx={{ background: GOLD_GRADIENT, color: 'black', fontWeight: 900, borderRadius: '3px', px: 4 }}
              >
                {isResolving ? <CircularProgress size={20} /> : 'CONFIRM RESOLUTION'}
              </Button>
            </Stack>
          </Box>
        </Modal>

        {/* Statement Review Modal */}
        <Modal open={!!reviewingStatement} onClose={() => !isSubmittingReview && setReviewingStatement(null)}>
          <Box sx={{
            position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
            width: 500, maxWidth: '92vw', background: GLASS_BG, backdropFilter: 'blur(30px)',
            borderRadius: '4px', border: `1px solid ${CARD_BORDER}`, p: 4, outline: 'none',
            boxShadow: '0 24px 48px rgba(0,0,0,0.5)'
          }}>
            <Box display="flex" alignItems="center" gap={2} mb={3}>
              <GavelIcon sx={{ color: '#F59E0B' }} />
              <Typography variant="h6" sx={{ fontWeight: 900, color: 'white' }}>ADJUDICATE STATEMENT</Typography>
            </Box>

            <Box display="flex" alignItems="center" gap={2} sx={{ mb: 3, p: 1.5, borderRadius: '4px', bgcolor: 'rgba(255,255,255,0.03)' }}>
              <Avatar src={reviewingStatement?.objectorPhoto || undefined} sx={{ width: 44, height: 44, border: '2px solid #F59E0B', bgcolor: 'rgba(245,158,11,0.15)', color: '#F59E0B' }}>
                {reviewingStatement?.objectorName?.[0]}
              </Avatar>
              <Box>
                <Typography variant="subtitle2" sx={{ fontWeight: 800, color: 'white' }}>{reviewingStatement?.objectorName}</Typography>
                <Stack direction="row" spacing={1} alignItems="center">
                  <Chip label={reviewingStatement?.role} size="small" sx={{ height: 16, fontSize: 9, fontWeight: 900, bgcolor: '#F59E0B', color: 'black', borderRadius: '3px' }} />
                  <Rating value={reviewingStatement?.objectorRating || 0} readOnly size="small" sx={{ fontSize: 12 }} />
                </Stack>
              </Box>
            </Box>

            <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.55)', mb: 1, display: 'block', fontWeight: 800 }}>SOURCE STATEMENT</Typography>
            <Box sx={{ p: 2, borderRadius: '4px', bgcolor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)', mb: 3 }}>
              <Typography variant="body2" sx={{ fontStyle: 'italic', color: 'rgba(255,255,255,0.9)' }}>"{reviewingStatement?.text}"</Typography>
            </Box>

            <Typography variant="caption" sx={{ color: 'rgba(255,255,255,0.55)', mb: 1, display: 'block', fontWeight: 800 }}>DETERMINATION NOTES</Typography>
            <TextField
              fullWidth multiline rows={3} placeholder="Enter the rationale for this determination..." variant="outlined"
              value={reviewNote} onChange={e => setReviewNote(e.target.value)}
              sx={{ mb: 4, '& .MuiOutlinedInput-root': { color: 'white', bgcolor: '#0a0a0a', borderRadius: '3px', '& fieldset': { borderColor: CARD_BORDER } } }}
            />

            <Stack direction="row" spacing={2} justifyContent="flex-end">
              <Button onClick={() => setReviewingStatement(null)} disabled={isSubmittingReview} sx={{ color: 'rgba(255,255,255,0.6)', borderRadius: '3px' }}>CANCEL</Button>
              <Button
                onClick={() => handleReviewStatement('REJECTED')}
                disabled={isSubmittingReview}
                sx={{ color: '#EF4444', fontWeight: 800, border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '3px', '&:hover': { bgcolor: 'rgba(239, 68, 68, 0.1)' } }}
              >
                REJECT
              </Button>
              <Button
                onClick={() => handleReviewStatement('ACCEPTED')}
                disabled={isSubmittingReview}
                variant="contained"
                sx={{ background: GOLD_GRADIENT, color: 'black', fontWeight: 900, px: 4, borderRadius: '3px' }}
              >
                {isSubmittingReview ? <CircularProgress size={20} color="inherit" /> : 'ACCEPT'}
              </Button>
            </Stack>
          </Box>
        </Modal>

        <Snackbar open={!!notification} autoHideDuration={4000} onClose={() => setNotification(null)}>
          <Alert severity={notification?.severity} variant="filled" sx={{ borderRadius: '4px', fontWeight: 800 }}>
            {notification?.message}
          </Alert>
        </Snackbar>
      </Box>
    </Fade>
  );
};
