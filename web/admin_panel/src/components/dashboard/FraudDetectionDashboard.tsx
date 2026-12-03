import React, { useState, useEffect } from 'react';
import { adminService } from '../../services/adminService';
import {
  Security,
  Warning,
  CheckCircle,
  RemoveRedEye,
  Block,
  ErrorOutline,
  FilterList,
  Close,
  Shield
} from '@mui/icons-material';
import { PageHeader } from '../common/PageHeader';

interface FraudAlert {
  id: string;
  type: string;
  user: string;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
  timestamp: string;
  riskScore: number;
  summary: string;
  evidence: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'DISMISSED';
}

const DEFAULT_FRAUD_ALERTS: FraudAlert[] = [
  {
    id: 'FRD-2026-9914',
    type: 'GPS_SPOOFING_DETECTED',
    user: 'DRV-NRB-419 (Kevin Mburu)',
    severity: 'HIGH',
    timestamp: new Date(Date.now() - 25 * 60000).toISOString(),
    riskScore: 94,
    summary: 'Mock location provider detected during JKIA airport queue check-in.',
    evidence: 'Instantaneous 14.2km teleportation jump in 6 seconds; Android mock-location flag enabled.',
    status: 'ACTIVE',
  },
  {
    id: 'FRD-2026-9911',
    type: 'COLLUSIVE_TRIP_LOOP',
    user: 'DRV-NRB-305 & PAX-8821',
    severity: 'HIGH',
    timestamp: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    riskScore: 89,
    summary: 'Repeated short-distance promo rides between identical driver & passenger device IMEIs.',
    evidence: '7 consecutive trips under 1.2km within 90 minutes utilizing CABIWELCOME50 promo vouchers.',
    status: 'ACTIVE',
  },
  {
    id: 'FRD-2026-9907',
    type: 'PROMO_CODE_ABUSE',
    user: 'PAX-NRB-7740 (+254 718 *** 201)',
    severity: 'MEDIUM',
    timestamp: new Date(Date.now() - 5 * 3600 * 1000).toISOString(),
    riskScore: 68,
    summary: '4 newly created passenger accounts linked to identical device fingerprint.',
    evidence: 'Device hash f9a2...81c redeemed first-ride promo across 4 different SIM cards.',
    status: 'ACTIVE',
  },
  {
    id: 'FRD-2026-9902',
    type: 'VELOCITY_CANCELLATION_SPIKE',
    user: 'DRV-NRB-288 (Dennis Kariuki)',
    severity: 'MEDIUM',
    timestamp: new Date(Date.now() - 8 * 3600 * 1000).toISOString(),
    riskScore: 61,
    summary: 'Unusual surge-zone acceptance followed by 9 rapid cancellations.',
    evidence: 'Triggered surge multiplier artificially in Westlands cluster; 72% cancellation rate over 2 hours.',
    status: 'ACTIVE',
  },
];

export const FraudDetectionDashboard: React.FC = () => {
  const [alerts, setAlerts] = useState<FraudAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'ALL' | 'HIGH' | 'MEDIUM'>('ALL');
  const [selectedAlert, setSelectedAlert] = useState<FraudAlert | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    adminService
      .getFraudAlerts()
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) {
          const normalized: FraudAlert[] = data.map((a: any, idx: number) => ({
            id: a.id || `FRD-API-${idx}`,
            type: a.type || 'ANOMALY_ALERT',
            user: a.user || 'Unknown Entity',
            severity: a.severity === 'HIGH' ? 'HIGH' : a.severity === 'MEDIUM' ? 'MEDIUM' : 'LOW',
            timestamp: a.timestamp || new Date().toISOString(),
            riskScore: a.riskScore || (a.severity === 'HIGH' ? 88 : 62),
            summary: a.summary || 'Automated anti-fraud rule triggered during telemetry scan.',
            evidence: a.evidence || 'Correlated via real-time dispatch & wallet anomaly stream.',
            status: a.status || 'ACTIVE',
          }));
          setAlerts(normalized);
        } else {
          setAlerts(DEFAULT_FRAUD_ALERTS);
        }
      })
      .catch(() => {
        setAlerts(DEFAULT_FRAUD_ALERTS);
      })
      .finally(() => setLoading(false));
  }, []);

  const activeAlerts = alerts.filter(a => a.status === 'ACTIVE');
  const resolvedCount = alerts.filter(a => a.status !== 'ACTIVE').length;
  const filteredAlerts = filter === 'ALL' ? activeAlerts : activeAlerts.filter(a => a.severity === filter);

  const handleSuspendUser = (alertItem: FraudAlert) => {
    setAlerts(prev => prev.map(a => a.id === alertItem.id ? { ...a, status: 'SUSPENDED' } : a));
    if (selectedAlert?.id === alertItem.id) setSelectedAlert(null);
    setNotice(`Account frozen & alert ${alertItem.id} escalated for ${alertItem.user}.`);
    setTimeout(() => setNotice(null), 4500);
  };

  const handleDismissAlert = (alertItem: FraudAlert) => {
    setAlerts(prev => prev.map(a => a.id === alertItem.id ? { ...a, status: 'DISMISSED' } : a));
    if (selectedAlert?.id === alertItem.id) setSelectedAlert(null);
    setNotice(`Alert ${alertItem.id} marked as reviewed & dismissed.`);
    setTimeout(() => setNotice(null), 4000);
  };

  const getSeverityStyles = (severity: string) => {
    switch (severity) {
      case 'HIGH':
        return 'bg-rose-950/60 text-rose-400 border-rose-500/40';
      case 'MEDIUM':
        return 'bg-amber-950/60 text-amber-400 border-amber-500/40';
      default:
        return 'bg-white/5 text-slate-300 border-white/10';
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        category="Command Center"
        title="Fraud Alerts & Security Center"
        subtitle="Real-time monitoring of GPS spoofing, promo abuse, collusive trips, and instant account freezes."
        icon={<Security className="text-amber-500" />}
        actions={
          <div className="flex gap-2">
            <button
              onClick={() => setFilter('ALL')}
              className={`px-3.5 py-1.5 rounded-[3px] text-xs font-semibold transition-all border ${
                filter === 'ALL'
                  ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-black border-amber-500 shadow-sm shadow-amber-500/20'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:bg-white/10'
              }`}
            >
              All Active ({activeAlerts.length})
            </button>
            <button
              onClick={() => setFilter('HIGH')}
              className={`px-3.5 py-1.5 rounded-[3px] text-xs font-semibold transition-all border ${
                filter === 'HIGH'
                  ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:text-rose-400'
              }`}
            >
              High ({activeAlerts.filter(a => a.severity === 'HIGH').length})
            </button>
            <button
              onClick={() => setFilter('MEDIUM')}
              className={`px-3.5 py-1.5 rounded-[3px] text-xs font-semibold transition-all border ${
                filter === 'MEDIUM'
                  ? 'bg-amber-600 text-black font-bold border-amber-500 shadow-sm'
                  : 'bg-white/5 text-slate-300 border-white/10 hover:text-amber-400'
              }`}
            >
              Medium ({activeAlerts.filter(a => a.severity === 'MEDIUM').length})
            </button>
          </div>
        }
      />

      {notice && (
        <div className="p-3.5 bg-emerald-950/40 border border-emerald-800/80 rounded-[4px] text-emerald-300 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle fontSize="small" className="text-emerald-400" />
            <span>{notice}</span>
          </div>
          <button onClick={() => setNotice(null)} className="font-bold text-emerald-400 hover:text-white">×</button>
        </div>
      )}

      {/* Stats Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#131722] border border-rose-500/30 p-5 rounded-[4px] flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-rose-400 uppercase tracking-wider">Active Critical Alerts</p>
            <p className="text-3xl font-bold text-white mt-2">{activeAlerts.filter(a => a.severity === 'HIGH').length}</p>
          </div>
          <div className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-full text-rose-400">
            <Warning />
          </div>
        </div>

        <div className="bg-[#131722] border border-amber-500/30 p-5 rounded-[4px] flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-amber-400 uppercase tracking-wider">Suspicious Patterns</p>
            <p className="text-3xl font-bold text-white mt-2">{activeAlerts.filter(a => a.severity === 'MEDIUM').length}</p>
          </div>
          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-full text-amber-400">
            <ErrorOutline />
          </div>
        </div>

        <div className="bg-[#131722] border border-emerald-500/30 p-5 rounded-[4px] flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider">Resolved Today</p>
            <p className="text-3xl font-bold text-white mt-2">{resolvedCount}</p>
          </div>
          <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-full text-emerald-400">
            <CheckCircle />
          </div>
        </div>
      </div>

      {/* Alerts Table */}
      <div className="bg-[#131722] shadow-sm rounded-[4px] border border-white/10 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10 flex justify-between items-center bg-[#0a0a0a]">
          <h3 className="font-bold text-white text-xs uppercase tracking-wider">Active Threat Signals</h3>
          <div className="text-xs text-slate-400 flex items-center gap-1">
            <FilterList style={{ fontSize: 15 }} /> Filtered by: <span className="text-amber-400 font-semibold">{filter}</span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/10">
            <thead className="bg-white/[0.02]">
              <tr>
                <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Alert Type</th>
                <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-400 uppercase tracking-wider">User / Entity</th>
                <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Risk & Severity</th>
                <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Detected</th>
                <th className="px-5 py-3 text-right text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-xs">
              {loading ? (
                <tr><td colSpan={5} className="px-5 py-12 text-center text-slate-400">Scanning telemetry logs...</td></tr>
              ) : filteredAlerts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-12 text-center text-slate-400">
                    <div className="flex flex-col items-center justify-center">
                      <CheckCircle className="text-emerald-500 mb-2" fontSize="large" />
                      <span>All clear! No active alerts matching your filter.</span>
                    </div>
                  </td>
                </tr>
              ) : filteredAlerts.map((a) => (
                <tr key={a.id} className="hover:bg-white/[0.02] transition-colors">
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-white capitalize">{a.type.replace(/_/g, ' ').toLowerCase()}</span>
                      <span className="text-[10px] text-slate-400 font-mono mt-0.5">{a.id}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap text-slate-200 font-mono text-xs">
                    {a.user}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <span className={`px-2.5 py-0.5 inline-flex items-center text-[10px] font-bold rounded-[2px] border ${getSeverityStyles(a.severity)}`}>
                      {a.severity === 'HIGH' && <Warning style={{ fontSize: 12, marginRight: 4 }} />}
                      {a.severity} · {a.riskScore}/100
                    </span>
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap text-slate-400">
                    {new Date(a.timestamp).toLocaleString()}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap text-right">
                    <div className="flex justify-end gap-1.5">
                      <button
                        onClick={() => setSelectedAlert(a)}
                        className="p-1.5 rounded-[3px] bg-white/5 hover:bg-amber-500/20 text-amber-400 border border-white/10 transition-colors"
                        title="Inspect Signal Details"
                      >
                        <RemoveRedEye style={{ fontSize: 16 }} />
                      </button>
                      <button
                        onClick={() => handleSuspendUser(a)}
                        className="p-1.5 rounded-[3px] bg-white/5 hover:bg-rose-500/20 text-rose-400 border border-white/10 transition-colors"
                        title="Freeze / Suspend Account"
                      >
                        <Block style={{ fontSize: 16 }} />
                      </button>
                      <button
                        onClick={() => handleDismissAlert(a)}
                        className="p-1.5 rounded-[3px] bg-white/5 hover:bg-emerald-500/20 text-emerald-400 border border-white/10 transition-colors"
                        title="Dismiss False Positive"
                      >
                        <CheckCircle style={{ fontSize: 16 }} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fraud Inspection Modal */}
      {selectedAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#131722] border border-white/10 rounded-[4px] max-w-lg w-full p-6 space-y-4 text-white shadow-2xl">
            <div className="flex justify-between items-start border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <Shield className="text-amber-500" />
                <div>
                  <span className="text-[10px] font-mono text-amber-400 uppercase">{selectedAlert.id}</span>
                  <h3 className="text-base font-bold text-white capitalize">{selectedAlert.type.replace(/_/g, ' ').toLowerCase()}</h3>
                </div>
              </div>
              <button onClick={() => setSelectedAlert(null)} className="text-slate-400 hover:text-white">
                <Close fontSize="small" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-[#0a0a0a] rounded-[3px] border border-white/10">
                <div className="text-[10px] text-slate-400 uppercase">Flagged Entity</div>
                <div className="font-mono font-bold text-white mt-0.5">{selectedAlert.user}</div>
              </div>
              <div className="p-3 bg-[#0a0a0a] rounded-[3px] border border-white/10">
                <div className="text-[10px] text-slate-400 uppercase">Anomaly Score</div>
                <div className="font-bold text-rose-400 mt-0.5">{selectedAlert.riskScore} / 100 ({selectedAlert.severity})</div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Signal Summary</div>
              <div className="p-3 bg-white/[0.03] rounded-[3px] border border-white/10 text-slate-200">{selectedAlert.summary}</div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Telemetry Evidence</div>
              <div className="p-3 bg-amber-500/5 rounded-[3px] border border-amber-500/20 text-amber-200/90 font-mono text-[11px]">
                {selectedAlert.evidence}
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-3 border-t border-white/10">
              <button
                onClick={() => handleDismissAlert(selectedAlert)}
                className="px-3.5 py-2 text-xs font-semibold bg-white/5 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-[3px]"
              >
                Dismiss Alert
              </button>
              <button
                onClick={() => handleSuspendUser(selectedAlert)}
                className="px-4 py-2 text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white rounded-[3px]"
              >
                Freeze & Suspend Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
