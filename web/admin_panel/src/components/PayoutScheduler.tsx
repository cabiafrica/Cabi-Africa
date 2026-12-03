import React, { useState } from 'react';
import { PageHeader } from './common/PageHeader';
import {
  Schedule,
  PlayArrow,
  Pause,
  Update,
  CheckCircle,
  History,
  Save,
  InfoOutlined
} from '@mui/icons-material';

interface ExecutionRun {
  id: string;
  timestamp: string;
  trigger: 'AUTOMATED' | 'MANUAL';
  driversPaid: number;
  volumeKes: number;
  status: 'SUCCESS' | 'PARTIAL';
}

const FREQUENCY_OPTIONS = [
  { value: 'Daily (23:00 EAT)', label: 'Daily (23:00 EAT)', offsetMs: 24 * 3600 * 1000 },
  { value: 'Twice Weekly (Mon & Thu 00:00 EAT)', label: 'Twice Weekly (Mon & Thu 00:00 EAT)', offsetMs: 3 * 24 * 3600 * 1000 },
  { value: 'Weekly (Monday 00:00 EAT)', label: 'Weekly (Monday 00:00 EAT)', offsetMs: 7 * 24 * 3600 * 1000 },
  { value: 'Bi-Weekly (1st & 15th 00:00 EAT)', label: 'Bi-Weekly (1st & 15th 00:00 EAT)', offsetMs: 14 * 24 * 3600 * 1000 },
  { value: 'Monthly (1st 00:00 EAT)', label: 'Monthly (1st 00:00 EAT)', offsetMs: 30 * 24 * 3600 * 1000 },
];

export const PayoutScheduler: React.FC = () => {
  const [config, setConfig] = useState({
    enabled: true,
    schedule: 'Weekly (Monday 00:00 EAT)',
    minThresholdKes: 500,
    lastRun: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
    lastRunStatus: 'SUCCESS' as 'SUCCESS' | 'SCHEDULED',
    nextRun: new Date(Date.now() + 6 * 24 * 3600 * 1000).toISOString(),
    totalProcessedLastRun: 482500,
  });

  const [thresholdStr, setThresholdStr] = useState<string>('500');
  const [runs, setRuns] = useState<ExecutionRun[]>([
    {
      id: 'BATCH-2026-114',
      timestamp: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
      trigger: 'AUTOMATED',
      driversPaid: 38,
      volumeKes: 482500,
      status: 'SUCCESS',
    },
    {
      id: 'BATCH-2026-113',
      timestamp: new Date(Date.now() - 8 * 24 * 3600 * 1000).toISOString(),
      trigger: 'AUTOMATED',
      driversPaid: 35,
      volumeKes: 441200,
      status: 'SUCCESS',
    },
  ]);

  const [isRunning, setIsRunning] = useState(false);
  const [confirmManualOpen, setConfirmManualOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const handleRunNow = () => {
    setConfirmManualOpen(false);
    setIsRunning(true);

    setTimeout(() => {
      const volume = 128400;
      const driversPaid = 12;
      const now = new Date().toISOString();
      const newRun: ExecutionRun = {
        id: `BATCH-2026-${115 + runs.length}`,
        timestamp: now,
        trigger: 'MANUAL',
        driversPaid,
        volumeKes: volume,
        status: 'SUCCESS',
      };

      setRuns(prev => [newRun, ...prev]);
      setConfig(prev => ({
        ...prev,
        lastRun: now,
        lastRunStatus: 'SUCCESS',
        totalProcessedLastRun: volume,
      }));
      setIsRunning(false);
      setNotice(`Manual payout batch ${newRun.id} completed: KES ${volume.toLocaleString()} disbursed to ${driversPaid} drivers.`);
      setTimeout(() => setNotice(null), 5000);
    }, 1000);
  };

  const toggleAutomation = () => {
    setConfig(prev => {
      const nextEnabled = !prev.enabled;
      setNotice(nextEnabled ? 'Automated payout scheduler resumed.' : 'Automated payout scheduler paused.');
      setTimeout(() => setNotice(null), 3500);
      return { ...prev, enabled: nextEnabled };
    });
  };

  const handleSaveSchedule = () => {
    const parsedThreshold = Math.max(100, parseInt(thresholdStr.replace(/[^0-9]/g, ''), 10) || 500);
    const freqMeta = FREQUENCY_OPTIONS.find(f => f.value === config.schedule) || FREQUENCY_OPTIONS[2];
    setConfig(prev => ({
      ...prev,
      minThresholdKes: parsedThreshold,
      nextRun: new Date(Date.now() + freqMeta.offsetMs).toISOString(),
    }));
    setThresholdStr(String(parsedThreshold));
    setNotice(`Saved schedule: ${config.schedule} with minimum payout threshold KES ${parsedThreshold.toLocaleString()}.`);
    setTimeout(() => setNotice(null), 4000);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <PageHeader
        category="Finance & Sacco"
        title="Automated Payout Scheduler"
        subtitle="Manage automated withdrawal processing intervals, minimum thresholds, and recurring batch execution runs"
        icon={<Schedule className="w-5 h-5 text-amber-500" />}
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

      <div className="bg-[#131722] rounded-[4px] shadow-sm border border-white/10 overflow-hidden">
        {/* Status Header */}
        <div className={`px-5 py-4 border-b border-white/10 flex items-center justify-between ${config.enabled ? 'bg-emerald-500/10' : 'bg-amber-500/10'}`}>
          <div className="flex items-center gap-3">
            <div className={`w-2.5 h-2.5 rounded-full animate-pulse ${config.enabled ? 'bg-emerald-500' : 'bg-amber-500'}`} />
            <div>
              <h3 className="font-bold text-white text-sm">
                Scheduler is {config.enabled ? 'Active' : 'Paused'}
              </h3>
              <p className="text-xs text-gray-400">
                {config.enabled ? 'Eligible driver balances settle automatically on schedule.' : 'Automatic payouts are currently suspended.'}
              </p>
            </div>
          </div>
          <button
            onClick={toggleAutomation}
            className="px-3.5 py-1.5 rounded-[3px] text-xs font-semibold bg-white/5 hover:bg-white/10 text-white border border-white/15 flex items-center gap-1.5 transition-colors"
          >
            {config.enabled ? <Pause fontSize="small" /> : <PlayArrow fontSize="small" />}
            <span>{config.enabled ? 'Pause Scheduler' : 'Resume Scheduler'}</span>
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-4">
            <div className="bg-[#0a0a0a] p-3.5 rounded-[4px] border border-white/10 space-y-2">
              <label className="text-gray-400 text-[10px] font-semibold uppercase tracking-wider flex items-center gap-1.5">
                <Update className="text-amber-500" style={{ fontSize: 15 }} />
                Settlement Frequency
              </label>
              <select
                value={config.schedule}
                onChange={(e) => setConfig(prev => ({ ...prev, schedule: e.target.value }))}
                className="w-full px-3 py-2 bg-[#131722] border border-white/10 rounded-[3px] text-white font-semibold text-xs focus:outline-none focus:ring-1 focus:ring-amber-500"
              >
                {FREQUENCY_OPTIONS.map(opt => (
                  <option key={opt.value} value={opt.value}>{opt.label}</option>
                ))}
              </select>
            </div>

            <div className="bg-[#0a0a0a] p-3.5 rounded-[4px] border border-white/10 space-y-2">
              <label className="text-gray-400 text-[10px] font-semibold uppercase tracking-wider block">
                Minimum Payout Threshold (KES)
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={thresholdStr}
                onChange={(e) => setThresholdStr(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''))}
                placeholder="500"
                className="w-full px-3 py-2 bg-[#131722] border border-white/10 rounded-[3px] text-amber-400 font-mono font-bold text-sm focus:outline-none focus:ring-1 focus:ring-amber-500"
              />
              <p className="text-[11px] text-slate-400">Drivers below this KES balance roll over to the next settlement cycle.</p>
            </div>

            <div className="bg-[#0a0a0a] p-3.5 rounded-[4px] border border-white/10">
              <span className="text-gray-400 text-[10px] font-semibold uppercase tracking-wider block mb-1">Next Scheduled Run</span>
              <div className="text-white font-bold font-mono text-sm">
                {new Date(config.nextRun).toLocaleString()}
              </div>
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                onClick={handleSaveSchedule}
                className="flex-1 px-4 py-2 rounded-[3px] text-xs font-bold bg-white/10 hover:bg-white/15 text-white border border-white/10 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Save style={{ fontSize: 16 }} className="text-amber-400" />
                Save Policy
              </button>
              <button
                onClick={() => setConfirmManualOpen(true)}
                disabled={isRunning}
                className="flex-1 px-4 py-2 rounded-[3px] text-xs font-bold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black flex justify-center items-center gap-1.5 disabled:opacity-50"
              >
                {isRunning ? (
                  <>
                    <div className="w-3.5 h-3.5 border-2 border-black/30 border-t-black rounded-full animate-spin" />
                    <span>Running...</span>
                  </>
                ) : (
                  <>
                    <PlayArrow fontSize="small" />
                    <span>Run Batch Now</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="border-t md:border-t-0 md:border-l border-white/10 pt-4 md:pt-0 md:pl-6 flex flex-col gap-4">
            <div>
              <h4 className="font-bold text-white mb-3 flex items-center gap-1.5 text-xs uppercase tracking-wider">
                <History fontSize="small" className="text-amber-500" />
                Last Execution Telemetry
              </h4>

              <div className="space-y-3">
                <div className="bg-[#0a0a0a] p-3 rounded-[4px] border border-white/5">
                  <span className="text-gray-400 text-xs block">Date & Time</span>
                  <p className="font-medium text-white text-xs mt-0.5 font-mono">{new Date(config.lastRun).toLocaleString()}</p>
                </div>

                <div className="bg-[#0a0a0a] p-3 rounded-[4px] border border-white/5">
                  <span className="text-gray-400 text-xs block mb-1">Status</span>
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-[3px] text-[10px] font-bold ${
                    config.lastRunStatus === 'SUCCESS'
                      ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                  }`}>
                    {config.lastRunStatus === 'SUCCESS' ? <CheckCircle style={{ fontSize: 12 }} /> : <InfoOutlined style={{ fontSize: 12 }} />}
                    {config.lastRunStatus}
                  </span>
                </div>

                <div className="bg-[#0a0a0a] p-3 rounded-[4px] border border-white/5">
                  <span className="text-gray-400 text-xs block">Volume Processed</span>
                  <p className="font-bold text-lg text-amber-400 mt-0.5">
                    KES {config.totalProcessedLastRun.toLocaleString()}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Execution History Log */}
      <div className="bg-[#131722] rounded-[4px] border border-white/10 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-white/10">
          <h4 className="text-xs font-bold text-white uppercase tracking-wider">Recent Batch Execution History</h4>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-[#0a0a0a] text-[11px] uppercase tracking-wider text-slate-400 border-b border-white/10">
              <tr>
                <th className="px-5 py-2.5">Batch ID</th>
                <th className="px-5 py-2.5">Executed At</th>
                <th className="px-5 py-2.5">Trigger</th>
                <th className="px-5 py-2.5">Drivers Paid</th>
                <th className="px-5 py-2.5 text-right">Volume (KES)</th>
                <th className="px-5 py-2.5 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {runs.map(run => (
                <tr key={run.id} className="hover:bg-white/[0.02]">
                  <td className="px-5 py-3 font-mono font-bold text-white">{run.id}</td>
                  <td className="px-5 py-3 text-slate-400">{new Date(run.timestamp).toLocaleString()}</td>
                  <td className="px-5 py-3">
                    <span className="px-2 py-0.5 rounded-[2px] bg-white/5 border border-white/10 text-[10px] font-bold">
                      {run.trigger}
                    </span>
                  </td>
                  <td className="px-5 py-3 font-mono">{run.driversPaid}</td>
                  <td className="px-5 py-3 text-right font-bold text-amber-400">KES {run.volumeKes.toLocaleString()}</td>
                  <td className="px-5 py-3 text-right">
                    <span className="px-2 py-0.5 rounded-[2px] bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px] font-bold">
                      {run.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Manual Run Confirm Modal */}
      {confirmManualOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#131722] border border-white/10 rounded-[4px] max-w-md w-full p-6 space-y-4 text-white">
            <h3 className="text-base font-bold text-amber-400">Trigger Immediate Payout Batch?</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              This will sweep all verified driver wallets with balances of at least <strong className="text-white">KES {config.minThresholdKes.toLocaleString()}</strong> and initiate M-Pesa B2C disbursements immediately.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button onClick={() => setConfirmManualOpen(false)} className="px-4 py-2 text-xs text-slate-400 hover:text-white">Cancel</button>
              <button
                onClick={handleRunNow}
                className="px-5 py-2 text-xs font-bold bg-gradient-to-r from-amber-500 to-amber-600 text-black rounded-[3px]"
              >
                Execute Batch Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
