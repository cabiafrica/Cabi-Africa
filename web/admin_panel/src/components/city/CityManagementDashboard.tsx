import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { adminService } from '../../services/adminService';
import {
  LocationCity,
  DirectionsCar,
  TrendingUp,
  ReportProblem,
  Settings,
  Map,
  AttachMoney,
  Warning,
  CheckCircle,
  Close,
  Save
} from '@mui/icons-material';
import { PageHeader } from '../common/PageHeader';

interface CityProfile {
  id: string;
  name: string;
  activeDrivers: number;
  totalTrips: number;
  avgSurge: number;
  complaints: number;
  baseFareKes: number;
  perKmKes: number;
  perMinKes: number;
  minFareKes: number;
  status: 'OPERATIONAL' | 'HIGH_DEMAND';
  alerts: { title: string; detail: string; level: 'warning' | 'info' }[];
}

const CITY_PROFILES: Record<string, CityProfile> = {
  nairobi: {
    id: 'nairobi',
    name: 'Nairobi',
    activeDrivers: 418,
    totalTrips: 3842,
    avgSurge: 1.35,
    complaints: 6,
    baseFareKes: 150,
    perKmKes: 42,
    perMinKes: 6,
    minFareKes: 250,
    status: 'OPERATIONAL',
    alerts: [
      { title: 'High Demand in CBD & Westlands', detail: 'Surge multiplier auto-set to 1.5x during evening commuter rush.', level: 'warning' },
      { title: 'Weather Advisory — Kilimani', detail: 'Light rain reported near Ngong Road. ETA buffers widened by 2 mins.', level: 'info' },
    ],
  },
  mombasa: {
    id: 'mombasa',
    name: 'Mombasa',
    activeDrivers: 184,
    totalTrips: 1490,
    avgSurge: 1.2,
    complaints: 3,
    baseFareKes: 140,
    perKmKes: 40,
    perMinKes: 5,
    minFareKes: 220,
    status: 'OPERATIONAL',
    alerts: [
      { title: 'Nyali Bridge Congestion', detail: 'Average crossing time +11 mins; routing via Bamburi feeder prioritized.', level: 'warning' },
      { title: 'Moi International Airport Queue', detail: '36 captains staged at Arrivals; wait time under 3 minutes.', level: 'info' },
    ],
  },
  kisumu: {
    id: 'kisumu',
    name: 'Kisumu',
    activeDrivers: 96,
    totalTrips: 724,
    avgSurge: 1.1,
    complaints: 1,
    baseFareKes: 120,
    perKmKes: 38,
    perMinKes: 5,
    minFareKes: 200,
    status: 'OPERATIONAL',
    alerts: [
      { title: 'Airport Arrivals Wave', detail: 'Scheduled evening flights landing at 19:15 EAT; driver staging healthy.', level: 'info' },
    ],
  },
  nakuru: {
    id: 'nakuru',
    name: 'Nakuru',
    activeDrivers: 74,
    totalTrips: 512,
    avgSurge: 1.05,
    complaints: 1,
    baseFareKes: 120,
    perKmKes: 36,
    perMinKes: 4,
    minFareKes: 180,
    status: 'OPERATIONAL',
    alerts: [
      { title: 'Highway Corridor Smooth', detail: 'All Nakuru CBD and Milimani dispatch zones operating normally.', level: 'info' },
    ],
  },
};

export const CityManagementDashboard: React.FC = () => {
  const navigate = useNavigate();
  const [selectedCityId, setSelectedCityId] = useState<string>('nairobi');
  const [cityStore, setCityStore] = useState<Record<string, CityProfile>>(CITY_PROFILES);
  const [loading, setLoading] = useState(true);
  const [fareModalOpen, setFareModalOpen] = useState(false);
  const [baseFareStr, setBaseFareStr] = useState('150');
  const [perKmStr, setPerKmStr] = useState('42');
  const [perMinStr, setPerMinStr] = useState('6');
  const [minFareStr, setMinFareStr] = useState('250');
  const [notice, setNotice] = useState<string | null>(null);

  const city = cityStore[selectedCityId] || cityStore.nairobi;

  useEffect(() => {
    setLoading(true);
    adminService
      .getCityKPIs(selectedCityId)
      .then((data) => {
        if (data && typeof data.activeDrivers === 'number' && data.activeDrivers > 0) {
          setCityStore((prev) => ({
            ...prev,
            [selectedCityId]: {
              ...prev[selectedCityId],
              activeDrivers: data.activeDrivers,
              totalTrips: data.totalTrips ?? prev[selectedCityId].totalTrips,
              avgSurge: data.avgSurge ?? prev[selectedCityId].avgSurge,
              complaints: data.complaints ?? prev[selectedCityId].complaints,
            },
          }));
        }
      })
      .catch(() => {
        // Keep seeded per-city telemetry intact offline
      })
      .finally(() => setLoading(false));
  }, [selectedCityId]);

  const openFareModal = () => {
    setBaseFareStr(String(city.baseFareKes));
    setPerKmStr(String(city.perKmKes));
    setPerMinStr(String(city.perMinKes));
    setMinFareStr(String(city.minFareKes));
    setFareModalOpen(true);
  };

  const handleSaveFares = () => {
    const updatedBase = Math.max(50, parseInt(baseFareStr, 10) || city.baseFareKes);
    const updatedKm = Math.max(10, parseInt(perKmStr, 10) || city.perKmKes);
    const updatedMin = Math.max(1, parseInt(perMinStr, 10) || city.perMinKes);
    const updatedMinFare = Math.max(100, parseInt(minFareStr, 10) || city.minFareKes);

    setCityStore((prev) => ({
      ...prev,
      [selectedCityId]: {
        ...prev[selectedCityId],
        baseFareKes: updatedBase,
        perKmKes: updatedKm,
        perMinKes: updatedMin,
        minFareKes: updatedMinFare,
      },
    }));
    setFareModalOpen(false);
    setNotice(`Updated ${city.name} fare tariff: Base KES ${updatedBase}, KES ${updatedKm}/km, Min KES ${updatedMinFare}.`);
    setTimeout(() => setNotice(null), 4000);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center p-12">
        <div className="text-slate-400 animate-pulse text-sm">Loading City Dashboard...</div>
      </div>
    );
  }

  const cards = [
    {
      label: 'Active Drivers',
      value: city.activeDrivers.toLocaleString(),
      icon: DirectionsCar,
      bgClass: 'bg-amber-500/10',
      textClass: 'text-amber-400',
    },
    {
      label: 'Total Trips (Today)',
      value: city.totalTrips.toLocaleString(),
      icon: LocationCity,
      bgClass: 'bg-emerald-500/10',
      textClass: 'text-emerald-400',
    },
    {
      label: 'Avg Surge Multiplier',
      value: `${city.avgSurge.toFixed(2)}x`,
      icon: TrendingUp,
      bgClass: 'bg-amber-500/10',
      textClass: 'text-amber-400',
    },
    {
      label: 'Open Complaints',
      value: city.complaints,
      icon: ReportProblem,
      bgClass: 'bg-rose-500/10',
      textClass: 'text-rose-400',
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        category="Growth & Platform"
        title={`City Management: ${city.name}`}
        subtitle="Real-time city performance, base fare tariffs, driver availability, and regional dispatch controls."
        icon={<LocationCity className="text-amber-500" />}
        badge={
          <span className="px-2.5 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-[3px] text-xs font-semibold flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            {city.status}
          </span>
        }
        actions={
          <select
            aria-label="Select City"
            value={selectedCityId}
            onChange={(e) => setSelectedCityId(e.target.value)}
            className="px-3 py-1.5 rounded-[3px] bg-[#0a0a0a] border border-white/10 text-white text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-amber-500"
          >
            <option value="nairobi">Nairobi Metro</option>
            <option value="mombasa">Mombasa Coast</option>
            <option value="kisumu">Kisumu Lakeside</option>
            <option value="nakuru">Nakuru Rift</option>
          </select>
        }
      />

      {notice && (
        <div className="p-3.5 bg-emerald-950/40 border border-emerald-800/80 rounded-[4px] text-emerald-300 text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle fontSize="small" className="text-emerald-400" />
            <span>{notice}</span>
          </div>
          <button onClick={() => setNotice(null)} className="font-bold text-emerald-400 hover:text-white">
            ×
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card, idx) => (
          <div key={idx} className="bg-[#131722] p-5 rounded-[4px] shadow-sm border border-white/10 transition-all hover:border-white/20">
            <div className="flex justify-between items-start mb-3">
              <div className={`p-2.5 rounded ${card.bgClass} ${card.textClass}`}>
                <card.icon fontSize="small" />
              </div>
            </div>
            <p className="text-xs font-medium text-slate-400 mb-1">{card.label}</p>
            <h3 className="text-2xl font-bold text-white">{card.value}</h3>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* SETTINGS PANEL */}
        <div className="lg:col-span-2 bg-[#131722] rounded-[4px] shadow-sm border border-white/10 p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <Settings className="text-amber-500" />
              Regional Configuration — {city.name}
            </h3>
            <span className="text-xs font-mono text-amber-400">
              Base KES {city.baseFareKes} · KES {city.perKmKes}/km · Min KES {city.minFareKes}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <button
              onClick={openFareModal}
              className="flex flex-col items-center justify-center p-5 border border-white/10 rounded-[4px] bg-[#0a0a0a] hover:border-amber-500/40 hover:bg-white/[0.04] transition-all group active:scale-95"
            >
              <div className="p-2.5 bg-amber-500/10 rounded mb-2 group-hover:scale-105 transition-transform">
                <AttachMoney className="text-amber-400" />
              </div>
              <span className="font-semibold text-white text-xs">Base Fare Tariff</span>
              <span className="text-[11px] text-slate-400 text-center mt-0.5">
                KES {city.baseFareKes} base / KES {city.perKmKes} km
              </span>
            </button>

            <button
              onClick={() => navigate('/surge-zones')}
              className="flex flex-col items-center justify-center p-5 border border-white/10 rounded-[4px] bg-[#0a0a0a] hover:border-amber-500/40 hover:bg-white/[0.04] transition-all group active:scale-95"
            >
              <div className="p-2.5 bg-amber-500/10 rounded mb-2 group-hover:scale-105 transition-transform">
                <TrendingUp className="text-amber-400" />
              </div>
              <span className="font-semibold text-white text-xs">Surge Settings</span>
              <span className="text-[11px] text-slate-400 text-center mt-0.5">Configure dynamic multipliers</span>
            </button>

            <button
              onClick={() => navigate('/airport-zones')}
              className="flex flex-col items-center justify-center p-5 border border-white/10 rounded-[4px] bg-[#0a0a0a] hover:border-amber-500/40 hover:bg-white/[0.04] transition-all group active:scale-95"
            >
              <div className="p-2.5 bg-amber-500/10 rounded mb-2 group-hover:scale-105 transition-transform">
                <Map className="text-amber-400" />
              </div>
              <span className="font-semibold text-white text-xs">Airport & Geofences</span>
              <span className="text-[11px] text-slate-400 text-center mt-0.5">Staging queues & borders</span>
            </button>
          </div>
        </div>

        {/* ALERTS PANEL */}
        <div className="bg-[#131722] rounded-[4px] shadow-sm border border-white/10 p-6">
          <h3 className="text-base font-bold text-white mb-4 flex items-center gap-2">
            <Warning className="text-amber-500" />
            Active Regional Alerts
          </h3>
          <div className="space-y-3">
            {city.alerts.map((al, i) => (
              <div
                key={i}
                className={`p-3 bg-[#0a0a0a] border rounded-[3px] text-xs ${
                  al.level === 'warning' ? 'border-amber-500/30' : 'border-white/10'
                }`}
              >
                <p className={`font-semibold ${al.level === 'warning' ? 'text-amber-400' : 'text-slate-200'}`}>
                  {al.title}
                </p>
                <p className="text-slate-400 mt-1">{al.detail}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Base Fare Pricing Modal */}
      {fareModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#131722] border border-white/10 rounded-[4px] max-w-md w-full p-6 space-y-4 text-white shadow-2xl">
            <div className="flex justify-between items-center border-b border-white/10 pb-3">
              <h3 className="text-base font-bold text-amber-400">Configure {city.name} Base Fare Tariff</h3>
              <button onClick={() => setFareModalOpen(false)} className="text-slate-400 hover:text-white">
                <Close fontSize="small" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Base Fare (KES)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={baseFareStr}
                  onChange={(e) => setBaseFareStr(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''))}
                  className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-amber-400 font-mono font-bold outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Per Kilometer (KES)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={perKmStr}
                  onChange={(e) => setPerKmStr(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''))}
                  className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white font-mono font-bold outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Per Minute (KES)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={perMinStr}
                  onChange={(e) => setPerMinStr(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''))}
                  className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white font-mono font-bold outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Minimum Trip Fare (KES)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={minFareStr}
                  onChange={(e) => setMinFareStr(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''))}
                  className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white font-mono font-bold outline-none focus:border-amber-500"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2.5 pt-2 border-t border-white/10">
              <button onClick={() => setFareModalOpen(false)} className="px-4 py-2 text-xs text-slate-400 hover:text-white">
                Cancel
              </button>
              <button
                onClick={handleSaveFares}
                className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold bg-gradient-to-r from-amber-500 to-amber-600 text-black rounded-[3px]"
              >
                <Save style={{ fontSize: 15 }} />
                Save Tariff
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
