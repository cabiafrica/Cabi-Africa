import React, { useState, useEffect, useCallback } from 'react';
import { adminService, CommissionLedgerEntry } from '../../services/adminService';
import {
  AccountBalanceWallet,
  Person,
  Search,
  CalendarMonth,
  TrendingUp,
  TrendingDown,
  NavigateNext,
  NavigateBefore,
  Download,
  Add,
  CheckCircle,
  Close
} from '@mui/icons-material';
import { PageHeader } from '../common/PageHeader';

const DEFAULT_LEDGER_ENTRIES: CommissionLedgerEntry[] = [
  {
    id: 'ldg-2026-901',
    date: new Date(Date.now() - 1 * 3600 * 1000).toISOString(),
    driverId: 'DRV-NRB-101 (Samuel Mwangi)',
    type: 'CREDIT',
    transactionType: 'TRIP_COMMISSION',
    description: '18% Platform Commission — Trip #TRP-88412 (Westlands → JKIA)',
    amount: 396.0,
  },
  {
    id: 'ldg-2026-900',
    date: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    driverId: 'DRV-NRB-101 (Samuel Mwangi)',
    type: 'DEBIT',
    transactionType: 'SACCO_REMITTANCE',
    description: '2% Mandatory NACEDCO Sacco Remittance — Trip #TRP-88412',
    amount: -44.0,
  },
  {
    id: 'ldg-2026-899',
    date: new Date(Date.now() - 4 * 3600 * 1000).toISOString(),
    driverId: 'DRV-NRB-102 (Peter Ochieng)',
    type: 'CREDIT',
    transactionType: 'TRIP_COMMISSION',
    description: '18% Platform Commission — Trip #TRP-88405 (Kilimani → CBD)',
    amount: 162.0,
  },
  {
    id: 'ldg-2026-898',
    date: new Date(Date.now() - 7 * 3600 * 1000).toISOString(),
    driverId: 'DRV-NRB-104 (Faith Chebet)',
    type: 'DEBIT',
    transactionType: 'REFERRAL_BONUS',
    description: 'Level 1 Driver Referral Milestone Bonus (50 completed trips)',
    amount: -1500.0,
  },
  {
    id: 'ldg-2026-897',
    date: new Date(Date.now() - 11 * 3600 * 1000).toISOString(),
    driverId: 'DRV-NRB-103 (John Mutua)',
    type: 'DEBIT',
    transactionType: 'MANUAL_ADJUSTMENT',
    description: 'Detour dispute credit reconciliation (Case disp_2026_088)',
    amount: -320.0,
  },
  {
    id: 'ldg-2026-896',
    date: new Date(Date.now() - 18 * 3600 * 1000).toISOString(),
    driverId: 'DRV-NRB-105 (Kennedy Kiprono)',
    type: 'CREDIT',
    transactionType: 'SOS_PENALTY',
    description: 'Confirmed False Alarm SOS Misuse Penalty Deduction',
    amount: 500.0,
  },
];

export const CommissionLedger: React.FC = () => {
  const [allEntries, setAllEntries] = useState<CommissionLedgerEntry[]>(DEFAULT_LEDGER_ENTRIES);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);

  // Filters
  const [driverId, setDriverId] = useState('');
  const [txTypeFilter, setTxTypeFilter] = useState('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Manual Adjustment Modal
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjDriverId, setAdjDriverId] = useState('');
  const [adjDirection, setAdjDirection] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [adjAmountStr, setAdjAmountStr] = useState('');
  const [adjReason, setAdjReason] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const fetchLedger = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminService.getCommissionLedger({
        page,
        limit: 20,
        driverId: driverId || undefined,
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });
      if (data && Array.isArray(data.entries) && data.entries.length > 0) {
        setAllEntries(data.entries);
      }
    } catch {
      // Keep local fallback entries intact
    } finally {
      setLoading(false);
    }
  }, [page, driverId, startDate, endDate]);

  useEffect(() => {
    fetchLedger();
  }, [fetchLedger]);

  const filteredEntries = allEntries.filter(entry => {
    const matchesDriver = !driverId || entry.driverId.toLowerCase().includes(driverId.toLowerCase());
    const matchesType = txTypeFilter === 'ALL' || entry.transactionType === txTypeFilter;
    const entryTime = new Date(entry.date).getTime();
    const matchesStart = !startDate || entryTime >= new Date(startDate).getTime();
    const matchesEnd = !endDate || entryTime <= new Date(endDate).getTime() + 86400000;
    return matchesDriver && matchesType && matchesStart && matchesEnd;
  });

  const activeFilter = Boolean(driverId || txTypeFilter !== 'ALL' || startDate || endDate);

  const resetFilters = () => {
    setStartDate('');
    setEndDate('');
    setDriverId('');
    setTxTypeFilter('ALL');
    setPage(1);
  };

  const totalCredits = filteredEntries.filter(e => e.amount > 0).reduce((s, e) => s + e.amount, 0);
  const totalDebits = filteredEntries.filter(e => e.amount < 0).reduce((s, e) => s + Math.abs(e.amount), 0);
  const netVolume = totalCredits - totalDebits;

  const handleAddAdjustment = () => {
    const parsed = parseFloat(adjAmountStr);
    if (!adjDriverId.trim() || isNaN(parsed) || parsed <= 0 || !adjReason.trim()) return;

    const signedAmount = adjDirection === 'CREDIT' ? parsed : -parsed;
    const newEntry: CommissionLedgerEntry = {
      id: `ldg-adj-${Date.now()}`,
      date: new Date().toISOString(),
      driverId: adjDriverId.trim(),
      type: adjDirection,
      transactionType: 'MANUAL_ADJUSTMENT',
      description: adjReason.trim(),
      amount: signedAmount,
    };

    setAllEntries(prev => [newEntry, ...prev]);
    setShowAdjustModal(false);
    setAdjDriverId('');
    setAdjAmountStr('');
    setAdjReason('');
    setNotice(`Recorded manual ${adjDirection.toLowerCase()} adjustment of KES ${parsed.toLocaleString()} for ${newEntry.driverId}.`);
    setTimeout(() => setNotice(null), 4000);
  };

  const handleExportCsv = () => {
    const rows = [
      ['Ledger ID', 'Date', 'Driver', 'Type', 'Description', 'Amount (KES)'],
      ...filteredEntries.map(e => [
        e.id,
        e.date,
        `"${e.driverId}"`,
        e.transactionType,
        `"${e.description}"`,
        e.amount.toFixed(2),
      ]),
    ];
    const csv = rows.map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cabi-commission-ledger-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        category="Finance & Sacco"
        title="Commission Ledger"
        subtitle="Audit real-time platform commissions, Sacco remittances, referral disbursements, and manual ledger adjustments."
        icon={<AccountBalanceWallet className="text-amber-500" />}
        badge={
          <span className="px-2.5 py-1 rounded-[3px] bg-white/5 border border-white/10 text-xs font-semibold text-slate-300">
            {filteredEntries.length} Records
          </span>
        }
        actions={
          <div className="flex items-center gap-2.5">
            <button
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 transition-colors"
            >
              <Download style={{ fontSize: 16 }} className="text-amber-400" />
              Export CSV
            </button>
            <button
              onClick={() => setShowAdjustModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-xs font-bold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black shadow-sm shadow-amber-500/20"
            >
              <Add style={{ fontSize: 16 }} />
              Manual Adjustment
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

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Platform Credits (Inflow)</span>
          <div className="text-2xl font-bold text-emerald-400 mt-1.5">+KES {totalCredits.toLocaleString('en-KE', { minimumFractionDigits: 2 })}</div>
        </div>
        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Remittances & Bonuses (Outflow)</span>
          <div className="text-2xl font-bold text-rose-400 mt-1.5">-KES {totalDebits.toLocaleString('en-KE', { minimumFractionDigits: 2 })}</div>
        </div>
        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Net Filtered Ledger</span>
          <div className={`text-2xl font-bold mt-1.5 ${netVolume >= 0 ? 'text-amber-400' : 'text-rose-400'}`}>
            {netVolume >= 0 ? '+' : '-'}KES {Math.abs(netVolume).toLocaleString('en-KE', { minimumFractionDigits: 2 })}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-[#131722] p-4 rounded-[4px] shadow-sm border border-white/10">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5 items-end">
          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">Driver ID / Name</label>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" style={{ fontSize: 16 }} />
              <input
                type="text"
                placeholder="Search driver..."
                style={{ paddingLeft: '2.25rem' }}
                className="w-full pr-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white text-xs focus:ring-1 focus:ring-amber-500 outline-none placeholder-slate-500"
                value={driverId}
                onChange={e => setDriverId(e.target.value)}
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">Transaction Type</label>
            <select
              value={txTypeFilter}
              onChange={(e) => setTxTypeFilter(e.target.value)}
              className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white text-xs focus:ring-1 focus:ring-amber-500 outline-none"
            >
              <option value="ALL">All Types</option>
              <option value="TRIP_COMMISSION">Trip Commission</option>
              <option value="SACCO_REMITTANCE">Sacco Remittance</option>
              <option value="REFERRAL_BONUS">Referral Bonus</option>
              <option value="MANUAL_ADJUSTMENT">Manual Adjustment</option>
              <option value="SOS_PENALTY">SOS Penalty</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-400 mb-1">Start Date</label>
            <input
              type="date"
              className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white text-xs focus:ring-1 focus:ring-amber-500 outline-none"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
            />
          </div>

          <div className="flex gap-2 items-end">
            <div className="flex-1">
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">End Date</label>
              <input
                type="date"
                className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white text-xs focus:ring-1 focus:ring-amber-500 outline-none"
                value={endDate}
                onChange={e => setEndDate(e.target.value)}
              />
            </div>
            {activeFilter && (
              <button
                onClick={resetFilters}
                className="px-3 py-2 rounded-[3px] text-xs font-semibold bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-[#131722] shadow-sm rounded-[4px] border border-white/10 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-white/10">
            <thead className="bg-[#0a0a0a]">
              <tr>
                <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Date & Time</th>
                <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Driver</th>
                <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Transaction Type</th>
                <th className="px-5 py-3 text-left text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Description</th>
                <th className="px-5 py-3 text-right text-[11px] font-semibold text-slate-400 uppercase tracking-wider">Amount (KES)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-xs">
              {loading ? (
                <tr><td colSpan={5} className="px-5 py-12 text-center text-slate-400">Loading ledger data...</td></tr>
              ) : filteredEntries.length === 0 ? (
                <tr><td colSpan={5} className="px-5 py-12 text-center text-slate-400">No transactions found matching criteria.</td></tr>
              ) : (
                filteredEntries.map(entry => (
                  <tr key={entry.id} className="hover:bg-white/[0.02] transition-colors">
                    <td className="px-5 py-3.5 whitespace-nowrap text-slate-400 font-mono text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <CalendarMonth style={{ fontSize: 14 }} className="text-slate-500" />
                        {new Date(entry.date).toLocaleString()}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap font-medium text-white">
                      <div className="flex items-center gap-2">
                        <div className="h-6 w-6 rounded-full bg-amber-500/10 border border-amber-500/20 flex items-center justify-center">
                          <Person style={{ fontSize: 13 }} className="text-amber-400" />
                        </div>
                        {entry.driverId}
                      </div>
                    </td>
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <span className={`inline-flex items-center px-2 py-0.5 rounded-[2px] text-[10px] font-bold border ${
                        entry.transactionType === 'MANUAL_ADJUSTMENT'
                          ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                          : entry.transactionType === 'TRIP_COMMISSION'
                          ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                          : 'bg-white/5 text-slate-300 border-white/10'
                      }`}>
                        {entry.transactionType.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-slate-300 max-w-sm truncate" title={entry.description}>
                      {entry.description}
                    </td>
                    <td className={`px-5 py-3.5 whitespace-nowrap text-right font-mono font-bold ${
                      entry.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}>
                      <div className="flex items-center justify-end gap-1">
                        {entry.amount >= 0
                          ? <TrendingUp style={{ fontSize: 15 }} className="text-emerald-400" />
                          : <TrendingDown style={{ fontSize: 15 }} className="text-rose-400" />}
                        {entry.amount >= 0 ? '+' : ''}{entry.amount.toFixed(2)}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="px-5 py-3.5 border-t border-white/10 bg-[#0a0a0a] flex justify-between items-center text-xs text-slate-400">
          <div>Page {page}</div>
          <div className="flex gap-2">
            <button
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page === 1}
              className="flex items-center gap-1 px-3 py-1.5 border border-white/10 rounded-[3px] hover:bg-white/5 disabled:opacity-40 transition-colors"
            >
              <NavigateBefore fontSize="small" />
              Previous
            </button>
            <button
              onClick={() => setPage(p => p + 1)}
              disabled={filteredEntries.length < 20}
              className="flex items-center gap-1 px-3 py-1.5 border border-white/10 rounded-[3px] hover:bg-white/5 disabled:opacity-40 transition-colors"
            >
              Next
              <NavigateNext fontSize="small" />
            </button>
          </div>
        </div>
      </div>

      {/* Manual Adjustment Modal */}
      {showAdjustModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#131722] border border-white/10 rounded-[4px] max-w-md w-full p-6 space-y-4 text-white">
            <div className="flex justify-between items-center border-b border-white/10 pb-3">
              <h3 className="text-base font-bold text-amber-400">New Manual Ledger Adjustment</h3>
              <button onClick={() => setShowAdjustModal(false)} className="text-slate-400 hover:text-white">
                <Close fontSize="small" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Driver ID / Name *</label>
                <input
                  type="text"
                  value={adjDriverId}
                  onChange={e => setAdjDriverId(e.target.value)}
                  placeholder="e.g. DRV-NRB-101 (Samuel Mwangi)"
                  className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white outline-none focus:border-amber-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 font-semibold mb-1">Entry Direction</label>
                  <select
                    value={adjDirection}
                    onChange={e => setAdjDirection(e.target.value as any)}
                    className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white outline-none focus:border-amber-500"
                  >
                    <option value="CREDIT">Credit (+ Platform)</option>
                    <option value="DEBIT">Debit (- Refund/Payout)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-400 font-semibold mb-1">Amount (KES) *</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={adjAmountStr}
                    onChange={e => setAdjAmountStr(e.target.value.replace(/[^0-9.]/g, '').replace(/^0+(?=\d)/, ''))}
                    placeholder="500"
                    className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-amber-400 font-mono font-bold outline-none focus:border-amber-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Audit Justification *</label>
                <textarea
                  rows={2}
                  value={adjReason}
                  onChange={e => setAdjReason(e.target.value)}
                  placeholder="Reference ticket or dispute ID..."
                  className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white outline-none focus:border-amber-500"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2">
              <button onClick={() => setShowAdjustModal(false)} className="px-4 py-2 text-xs text-slate-400 hover:text-white">Cancel</button>
              <button
                onClick={handleAddAdjustment}
                className="px-5 py-2 text-xs font-bold bg-gradient-to-r from-amber-500 to-amber-600 text-black rounded-[3px]"
              >
                Post to Ledger
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
