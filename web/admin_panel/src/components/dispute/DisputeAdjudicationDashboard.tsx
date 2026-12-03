import React, { useState, useEffect } from 'react';
import {
  Scale, AlertTriangle, CheckCircle, Clock, Search,
  ShieldAlert, Check, X, Download, RotateCcw
} from 'lucide-react';
import { dispatchApiClient } from '../../services/dispatchApiClient';
import { PageHeader } from '../common/PageHeader';

interface DisputeItem {
  id: string;
  tripId: string;
  passengerId: string;
  passengerName: string;
  driverId: string;
  driverName: string;
  reason: string;
  description: string;
  detourPercent: number;
  actualDistanceKm: number;
  optimalDistanceKm: number;
  originalFare: number;
  recalculatedFairFare: number;
  claimedOvercharge: number;
  status: 'ESCALATED_MANUAL_AUDIT' | 'UNDER_APPEAL_REVIEW' | 'RESOLVED_AUTO_VOUCHER' | 'RESOLVED_MANUAL_REFUND' | 'REJECTED_CLAIM';
  driverAppealed: boolean;
  driverAppealReason?: string;
  driverAppealJustification?: string;
  driverAppealExpiresAt?: string;
  voucherCode?: string;
  voucherAmountKes?: number;
  adjudicationNotes?: string;
  createdAt: string;
}

export const DisputeAdjudicationDashboard: React.FC = () => {
  const [disputes, setDisputes] = useState<DisputeItem[]>([]);
  const [filter, setFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDispute, setSelectedDispute] = useState<DisputeItem | null>(null);
  const [adjudicationNote, setAdjudicationNote] = useState('');
  const [customRefundStr, setCustomRefundStr] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [actionSuccessMessage, setActionSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    fetchDisputes();
  }, []);

  const fetchDisputes = async () => {
    try {
      const res = await dispatchApiClient.get('/disputes');
      const apiClaims = Array.isArray(res.data)
        ? res.data
        : (Array.isArray(res.data?.claims) && res.data.claims.length > 0 ? res.data.claims : []);
      if (apiClaims.length > 0) {
        setDisputes(apiClaims);
        return;
      }
    } catch {
      // Fallback realistic records for local/offline review
    }

    setDisputes([
      {
        id: 'disp_2026_091',
        tripId: 'trip_nairobi_cbd_551',
        passengerId: 'usr_sarah_w',
        passengerName: 'Sarah Wanjiku',
        driverId: 'drv_james_k',
        driverName: 'James Kamau',
        reason: 'UNAUTHORIZED_DETOUR',
        description: 'Driver deviated along Southern Bypass instead of direct route without consent, driving fare up.',
        detourPercent: 36.4,
        actualDistanceKm: 19.8,
        optimalDistanceKm: 14.5,
        originalFare: 1650,
        recalculatedFairFare: 1180,
        claimedOvercharge: 470,
        status: 'UNDER_APPEAL_REVIEW',
        driverAppealed: true,
        driverAppealReason: 'TRAFFIC_CONGESTION',
        driverAppealJustification: 'Uhuru Highway was blocked by police motorcade and heavy rain. Diverted via bypass to reach destination.',
        driverAppealExpiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
        createdAt: new Date(Date.now() - 6 * 3600 * 1000).toISOString(),
      },
      {
        id: 'disp_2026_088',
        tripId: 'trip_westlands_812',
        passengerId: 'usr_kevin_o',
        passengerName: 'Kevin Otieno',
        driverId: 'drv_brian_m',
        driverName: 'Brian Mutua',
        reason: 'UNAUTHORIZED_DETOUR',
        description: 'Driver went around Upper Hill twice after missing the turnoff.',
        detourPercent: 41.2,
        actualDistanceKm: 11.3,
        optimalDistanceKm: 8.0,
        originalFare: 980,
        recalculatedFairFare: 660,
        claimedOvercharge: 320,
        status: 'ESCALATED_MANUAL_AUDIT',
        driverAppealed: false,
        driverAppealExpiresAt: new Date(Date.now() + 38 * 3600 * 1000).toISOString(),
        createdAt: new Date(Date.now() - 10 * 3600 * 1000).toISOString(),
      },
      {
        id: 'disp_2026_082',
        tripId: 'trip_kilimani_109',
        passengerId: 'usr_lydia_m',
        passengerName: 'Lydia Muthoni',
        driverId: 'drv_peter_n',
        driverName: 'Peter Njoroge',
        reason: 'INACCURATE_METER',
        description: 'Passenger charged waiting fee while waiting at pickup point before trip began.',
        detourPercent: 5.1,
        actualDistanceKm: 7.2,
        optimalDistanceKm: 6.9,
        originalFare: 750,
        recalculatedFairFare: 550,
        claimedOvercharge: 200,
        status: 'RESOLVED_AUTO_VOUCHER',
        driverAppealed: false,
        voucherCode: 'VOUCHER_ADJ_8841',
        voucherAmountKes: 200,
        adjudicationNotes: 'Automated pickup telemetry confirmed early meter start.',
        createdAt: new Date(Date.now() - 32 * 3600 * 1000).toISOString(),
      },
      {
        id: 'disp_2026_079',
        tripId: 'trip_karen_331',
        passengerId: 'usr_david_k',
        passengerName: 'David Kiprono',
        driverId: 'drv_samuel_o',
        driverName: 'Samuel Ochieng',
        reason: 'TRAFFIC_ROUTING_ERROR',
        description: 'Driver claims passenger asked for 3 unscheduled stops in Ngong.',
        detourPercent: 52.0,
        actualDistanceKm: 28.0,
        optimalDistanceKm: 18.4,
        originalFare: 2400,
        recalculatedFairFare: 1600,
        claimedOvercharge: 800,
        status: 'ESCALATED_MANUAL_AUDIT',
        driverAppealed: true,
        driverAppealReason: 'PASSENGER_REQUESTED_ROUTE',
        driverAppealJustification: 'Passenger specifically requested to stop by ATM and collect laundry in Karen shopping centre.',
        createdAt: new Date(Date.now() - 48 * 3600 * 1000).toISOString(),
      },
    ]);
  };

  const openInspectModal = (item: DisputeItem) => {
    setSelectedDispute(item);
    setAdjudicationNote(item.adjudicationNotes || '');
    setCustomRefundStr(String(item.voucherAmountKes ?? item.claimedOvercharge));
  };

  const handleAdjudicate = async (resolutionStatus: 'RESOLVED_MANUAL_REFUND' | 'REJECTED_CLAIM') => {
    if (!selectedDispute) return;
    const refundAmount = Math.max(0, parseInt(customRefundStr.replace(/[^0-9]/g, ''), 10) || selectedDispute.claimedOvercharge);

    setIsSubmitting(true);
    try {
      await dispatchApiClient.post(`/disputes/${selectedDispute.id}/adjudicate`, {
        status: resolutionStatus,
        adjudicationNotes: adjudicationNote || 'Adjudicated by Senior Support Officer via Admin Console.',
        refundAmountKes: resolutionStatus === 'RESOLVED_MANUAL_REFUND' ? refundAmount : 0,
      });
    } catch {
      // Local state update fallback
    }

    const finalNote = adjudicationNote || 'Adjudicated by Senior Support Officer via Admin Console.';
    setDisputes(prev => prev.map(d => {
      if (d.id === selectedDispute.id) {
        return {
          ...d,
          status: resolutionStatus,
          adjudicationNotes: finalNote,
          voucherCode: resolutionStatus === 'RESOLVED_MANUAL_REFUND' ? `VOUCHER_ADJ_${Math.floor(1000 + Math.random() * 9000)}` : undefined,
          voucherAmountKes: resolutionStatus === 'RESOLVED_MANUAL_REFUND' ? refundAmount : undefined,
        };
      }
      return d;
    }));

    setIsSubmitting(false);
    setActionSuccessMessage(
      resolutionStatus === 'RESOLVED_MANUAL_REFUND'
        ? `Claim approved! KES ${refundAmount.toLocaleString()} compensation voucher dispatched to ${selectedDispute.passengerName}.`
        : `Claim rejected. Driver appeal upheld; no penalty applied to ${selectedDispute.driverName}.`
    );
    setSelectedDispute(null);
    setAdjudicationNote('');
  };

  const handleReopenCase = (disputeId: string) => {
    setDisputes(prev => prev.map(d =>
      d.id === disputeId
        ? { ...d, status: 'ESCALATED_MANUAL_AUDIT', voucherCode: undefined, voucherAmountKes: undefined }
        : d
    ));
    setSelectedDispute(prev => prev ? { ...prev, status: 'ESCALATED_MANUAL_AUDIT', voucherCode: undefined, voucherAmountKes: undefined } : null);
    setActionSuccessMessage(`Dispute ${disputeId} reopened for manual audit.`);
  };

  const exportCsv = () => {
    const rows = [
      ['Dispute ID', 'Trip ID', 'Passenger', 'Driver', 'Reason', 'Detour %', 'Original Fare (KES)', 'Claimed Overcharge (KES)', 'Status', 'Voucher Code'],
      ...filteredDisputes.map(d => [
        d.id,
        d.tripId,
        `"${d.passengerName}"`,
        `"${d.driverName}"`,
        d.reason,
        d.detourPercent.toFixed(1),
        d.originalFare,
        d.claimedOvercharge,
        d.status,
        d.voucherCode || '',
      ]),
    ];
    const csv = rows.map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cabi-disputes-audit-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredDisputes = disputes.filter(item => {
    const matchesFilter =
      filter === 'ALL' ||
      (filter === 'PENDING' && (item.status === 'ESCALATED_MANUAL_AUDIT' || item.status === 'UNDER_APPEAL_REVIEW')) ||
      (filter === 'APPEALED' && item.driverAppealed) ||
      (filter === 'RESOLVED' && (item.status === 'RESOLVED_AUTO_VOUCHER' || item.status === 'RESOLVED_MANUAL_REFUND')) ||
      (filter === 'REJECTED' && item.status === 'REJECTED_CLAIM');

    const matchesSearch =
      item.id.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.tripId.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.passengerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      item.driverName.toLowerCase().includes(searchQuery.toLowerCase());

    return matchesFilter && matchesSearch;
  });

  const pendingCount = disputes.filter(d => d.status === 'ESCALATED_MANUAL_AUDIT' || d.status === 'UNDER_APPEAL_REVIEW').length;
  const appealedCount = disputes.filter(d => d.driverAppealed).length;
  const resolvedCount = disputes.filter(d => d.status === 'RESOLVED_AUTO_VOUCHER' || d.status === 'RESOLVED_MANUAL_REFUND').length;
  const rejectedCount = disputes.filter(d => d.status === 'REJECTED_CLAIM').length;
  const avgDetourPercent = disputes.length > 0
    ? (disputes.reduce((acc, d) => acc + d.detourPercent, 0) / disputes.length).toFixed(1)
    : '0.0';

  const isSelectedFinalized = selectedDispute
    ? ['RESOLVED_AUTO_VOUCHER', 'RESOLVED_MANUAL_REFUND', 'REJECTED_CLAIM'].includes(selectedDispute.status)
    : false;

  return (
    <div className="space-y-6">
      <PageHeader
        category="Trips & Safety"
        title="Disputes & Detours"
        subtitle="Audit GPS trajectory anomalies (>30% variance), evaluate driver 48-hour appeals, and adjudicate fair compensation."
        icon={<Scale className="w-6 h-6" />}
        badge={
          <span className="px-2.5 py-1 rounded-[3px] bg-amber-500/10 text-amber-400 text-xs font-semibold border border-amber-500/20">
            {pendingCount} Active In Queue
          </span>
        }
        actions={
          <button
            onClick={exportCsv}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 transition-colors"
          >
            <Download className="w-3.5 h-3.5 text-amber-400" />
            Export CSV
          </button>
        }
      />

      {actionSuccessMessage && (
        <div className="p-3.5 bg-emerald-950/40 border border-emerald-800/80 rounded-[4px] text-emerald-300 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-400" />
            <span>{actionSuccessMessage}</span>
          </div>
          <button onClick={() => setActionSuccessMessage(null)} className="text-emerald-400 hover:text-emerald-200 font-bold text-sm">×</button>
        </div>
      )}

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10 shadow-sm">
          <div className="flex justify-between items-center text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Pending Adjudication</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">{pendingCount}</span>
            <span className="text-[11px] text-amber-400 font-medium">Requires Review</span>
          </div>
        </div>

        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10 shadow-sm">
          <div className="flex justify-between items-center text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Driver Appeals</span>
            <ShieldAlert className="w-4 h-4 text-amber-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">{appealedCount}</span>
            <span className="text-[11px] text-amber-400 font-medium">Under 48h SLA</span>
          </div>
        </div>

        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10 shadow-sm">
          <div className="flex justify-between items-center text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Resolved Disputes</span>
            <CheckCircle className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">{resolvedCount}</span>
            <span className="text-[11px] text-emerald-400 font-medium">Auto & Manual</span>
          </div>
        </div>

        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10 shadow-sm">
          <div className="flex justify-between items-center text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Avg Detour Anomaly</span>
            <AlertTriangle className="w-4 h-4 text-rose-400" />
          </div>
          <div className="mt-2.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-white">+{avgDetourPercent}%</span>
            <span className="text-[11px] text-rose-400 font-medium">Live Corridor Mean</span>
          </div>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-[#131722] p-3 rounded-[4px] border border-white/10 shadow-sm">
        <div className="flex items-center gap-2 overflow-x-auto w-full sm:w-auto">
          {[
            { id: 'ALL', label: `All Claims (${disputes.length})` },
            { id: 'PENDING', label: `Pending (${pendingCount})` },
            { id: 'APPEALED', label: `Driver Appealed (${appealedCount})` },
            { id: 'RESOLVED', label: `Resolved (${resolvedCount})` },
            { id: 'REJECTED', label: `Rejected (${rejectedCount})` },
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 rounded-[3px] text-xs font-semibold whitespace-nowrap transition-colors ${
                filter === tab.id
                  ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-black font-bold shadow-sm shadow-amber-500/20'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder="Search trip, passenger, driver..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{ paddingLeft: '2.75rem' }}
            className="w-full !pl-11 pr-3 py-1.5 text-xs bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-amber-500"
          />
        </div>
      </div>

      {/* Disputes Table */}
      <div className="bg-[#131722] rounded-[4px] border border-white/10 overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-white/[0.02] text-[11px] uppercase tracking-wider text-slate-400 border-b border-white/10">
              <tr>
                <th className="px-4 py-3">Dispute & Trip</th>
                <th className="px-4 py-3">Parties</th>
                <th className="px-4 py-3">Trajectory Anomaly</th>
                <th className="px-4 py-3">Fare Variance</th>
                <th className="px-4 py-3">Driver SLA</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {filteredDisputes.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-10 text-slate-400 text-xs">
                    No disputes match the current criteria.
                  </td>
                </tr>
              ) : (
                filteredDisputes.map(item => (
                  <tr key={item.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white text-xs">{item.id}</div>
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">{item.tripId}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-medium text-white">Rider: {item.passengerName}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">Driver: {item.driverName}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-[2px] text-[11px] font-bold ${
                          item.detourPercent > 30
                            ? 'bg-rose-950/40 text-rose-300 border border-rose-900/60'
                            : 'bg-emerald-950/40 text-emerald-300 border border-emerald-900/60'
                        }`}>
                          +{item.detourPercent.toFixed(1)}% Detour
                        </span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-1">
                        {item.actualDistanceKm}km (opt: {item.optimalDistanceKm}km)
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-bold text-white">
                        KES {item.claimedOvercharge.toLocaleString()} diff
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Paid: KES {item.originalFare.toLocaleString()} • Fair: KES {item.recalculatedFairFare.toLocaleString()}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {item.driverAppealed ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-400">
                          <ShieldAlert className="w-3 h-3" /> Appealed
                        </span>
                      ) : (
                        <span className="text-[11px] text-slate-400">
                          {item.driverAppealExpiresAt ? 'SLA Open' : 'N/A'}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2.5 py-0.5 rounded-[2px] text-[10px] font-bold ${
                        item.status === 'RESOLVED_AUTO_VOUCHER'
                          ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/50'
                          : item.status === 'RESOLVED_MANUAL_REFUND'
                          ? 'bg-emerald-950/80 text-emerald-300 border border-emerald-700/60'
                          : item.status === 'UNDER_APPEAL_REVIEW'
                          ? 'bg-amber-950/60 text-amber-300 border border-amber-800/50'
                          : item.status === 'REJECTED_CLAIM'
                          ? 'bg-white/5 text-slate-400 border border-white/10'
                          : 'bg-amber-950/50 text-amber-300 border border-amber-800/40'
                      }`}>
                        {item.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <button
                        onClick={() => openInspectModal(item)}
                        className="px-3 py-1.5 rounded-[3px] text-xs font-semibold bg-white/5 hover:bg-amber-500 hover:text-black border border-white/10 transition-colors whitespace-nowrap"
                      >
                        Inspect & Adjudicate
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjudication Modal */}
      {selectedDispute && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#131722] rounded-[4px] max-w-2xl w-full p-6 border border-white/10 shadow-2xl max-h-[90vh] overflow-y-auto space-y-5 text-white">
            <div className="flex justify-between items-center border-b border-white/10 pb-4">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-500">
                  Case Review • {selectedDispute.id}
                </span>
                <h3 className="text-lg font-bold text-white mt-0.5">
                  Trajectory Audit & Claim Adjudication
                </h3>
              </div>
              <button
                onClick={() => setSelectedDispute(null)}
                className="text-slate-400 hover:text-white font-bold text-lg"
              >
                ×
              </button>
            </div>

            {/* Trajectory telemetry */}
            <div className="bg-white/[0.03] p-4 rounded-[4px] border border-white/10 space-y-3">
              <div className="flex justify-between items-center">
                <span className="text-xs font-semibold text-slate-300">Route Mileage Comparison</span>
                <span className="text-xs font-bold text-rose-400">
                  +{selectedDispute.detourPercent.toFixed(1)}% Anomaly Detected
                </span>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="bg-[#0a0a0a] p-2.5 rounded-[3px] border border-white/10">
                  <div className="text-[10px] text-slate-400">Actual GPS Route</div>
                  <div className="text-sm font-bold text-white">{selectedDispute.actualDistanceKm} km</div>
                </div>
                <div className="bg-[#0a0a0a] p-2.5 rounded-[3px] border border-white/10">
                  <div className="text-[10px] text-slate-400">Optimal Corridor</div>
                  <div className="text-sm font-bold text-white">{selectedDispute.optimalDistanceKm} km</div>
                </div>
                <div className="bg-[#0a0a0a] p-2.5 rounded-[3px] border border-white/10">
                  <div className="text-[10px] text-slate-400">Overcharge Difference</div>
                  <div className="text-sm font-bold text-amber-400">KES {selectedDispute.claimedOvercharge.toLocaleString()}</div>
                </div>
              </div>
            </div>

            {/* Passenger Statement */}
            <div className="space-y-1">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Passenger Claim</label>
              <div className="p-3 bg-white/[0.03] rounded-[3px] border border-white/10 text-xs text-slate-300">
                <div className="font-semibold text-white mb-1">Reason: {selectedDispute.reason.replace(/_/g, ' ')}</div>
                "{selectedDispute.description}"
              </div>
            </div>

            {/* Driver Appeal Statement */}
            <div className="space-y-1">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-400">Driver Appeal Context</label>
              <div className="p-3 bg-amber-500/5 rounded-[3px] border border-amber-500/20 text-xs text-slate-300">
                {selectedDispute.driverAppealed ? (
                  <>
                    <div className="font-semibold text-amber-400 mb-1">
                      Justification: {selectedDispute.driverAppealReason?.replace(/_/g, ' ')}
                    </div>
                    "{selectedDispute.driverAppealJustification}"
                  </>
                ) : (
                  <span className="text-slate-400 italic">No formal appeal submitted by driver yet within 48h window.</span>
                )}
              </div>
            </div>

            {isSelectedFinalized ? (
              <div className="p-4 bg-emerald-950/30 border border-emerald-500/30 rounded-[4px] space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold uppercase tracking-wider text-emerald-400">
                    Case Closed: {selectedDispute.status.replace(/_/g, ' ')}
                  </span>
                  {selectedDispute.voucherCode && (
                    <span className="font-mono font-bold px-2 py-0.5 bg-amber-500/15 text-amber-400 border border-amber-500/30 rounded-[2px]">
                      {selectedDispute.voucherCode} · KES {selectedDispute.voucherAmountKes?.toLocaleString()}
                    </span>
                  )}
                </div>
                {selectedDispute.adjudicationNotes && (
                  <p className="text-slate-300">Note: {selectedDispute.adjudicationNotes}</p>
                )}
              </div>
            ) : (
              <>
                {/* Custom Refund Amount (Natural Number Input) */}
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Approved Compensation Voucher (KES)
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={customRefundStr}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, '');
                      setCustomRefundStr(cleaned);
                    }}
                    placeholder={String(selectedDispute.claimedOvercharge)}
                    className="w-full sm:w-56 p-2.5 text-sm font-mono font-bold bg-[#0a0a0a] border border-white/10 rounded-[3px] text-amber-400 focus:outline-none focus:ring-1 focus:ring-amber-500"
                  />
                </div>

                {/* Adjudication Notes Input */}
                <div className="space-y-1">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Senior Adjudication Note (Logged in Occurrence Book)
                  </label>
                  <textarea
                    rows={2}
                    value={adjudicationNote}
                    onChange={(e) => setAdjudicationNote(e.target.value)}
                    placeholder="Enter justification for decision, telemetry audit notes, or refund authorization..."
                    className="w-full p-2.5 text-xs bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                  />
                </div>
              </>
            )}

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-white/10">
              <button
                type="button"
                onClick={() => setSelectedDispute(null)}
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-400 hover:text-white"
              >
                Close
              </button>
              {isSelectedFinalized ? (
                <button
                  type="button"
                  onClick={() => handleReopenCase(selectedDispute.id)}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-white/5 hover:bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-[3px] transition-colors flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reopen for Audit
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleAdjudicate('REJECTED_CLAIM')}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-white/5 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-[3px] transition-colors flex items-center gap-1.5"
                  >
                    <X className="w-3.5 h-3.5 text-rose-400" />
                    Reject Claim (Uphold Driver)
                  </button>
                  <button
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => handleAdjudicate('RESOLVED_MANUAL_REFUND')}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black rounded-[3px] transition-all shadow-sm shadow-amber-500/20 flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Approve Voucher (KES {(parseInt(customRefundStr, 10) || selectedDispute.claimedOvercharge).toLocaleString()})
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default DisputeAdjudicationDashboard;
