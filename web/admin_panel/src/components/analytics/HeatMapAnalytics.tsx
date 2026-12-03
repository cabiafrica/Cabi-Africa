import React, { useState, useEffect, useMemo } from 'react';
import { adminService } from '../../services/adminService';
import {
  Whatshot,
  People,
  DirectionsCar,
  FilterList,
  TrendingUp,
  MyLocation,
  Speed
} from '@mui/icons-material';
import { PageHeader } from '../common/PageHeader';
import CabiMap from '../CabiMap';

interface HeatPoint {
  id: string;
  zone: string;
  lat: number;
  lng: number;
  intensity: number; // 0.1 to 1.0
  activeRequests: number;
  availableDrivers: number;
  serviceId: string;
}

const DEFAULT_SERVICES = [
  { id: 'ALL', name: 'All Services' },
  { id: 'cabi_go', name: 'Cabi Go (Economy)' },
  { id: 'cabi_comfort', name: 'Cabi Comfort' },
  { id: 'cabi_premium', name: 'Cabi Premium' },
  { id: 'cabi_boda', name: 'Cabi Boda' },
];

const CITY_CENTERS: Record<string, { name: string; center: [number, number]; points: HeatPoint[] }> = {
  nairobi: {
    name: 'Nairobi Metro',
    center: [-1.2921, 36.8219],
    points: [
      { id: 'pt-cbd', zone: 'Nairobi CBD / Moi Ave', lat: -1.2864, lng: 36.8235, intensity: 0.94, activeRequests: 142, availableDrivers: 68, serviceId: 'cabi_go' },
      { id: 'pt-west', zone: 'Westlands / Sarit Corridor', lat: -1.2648, lng: 36.8045, intensity: 0.88, activeRequests: 118, availableDrivers: 74, serviceId: 'cabi_comfort' },
      { id: 'pt-jkia', zone: 'JKIA International Arrivals', lat: -1.3192, lng: 36.9278, intensity: 0.91, activeRequests: 96, availableDrivers: 52, serviceId: 'cabi_premium' },
      { id: 'pt-kili', zone: 'Kilimani / Yaya Centre', lat: -1.2926, lng: 36.7878, intensity: 0.76, activeRequests: 84, availableDrivers: 69, serviceId: 'cabi_comfort' },
      { id: 'pt-uhill', zone: 'Upper Hill Financial District', lat: -1.2994, lng: 36.8156, intensity: 0.82, activeRequests: 91, availableDrivers: 45, serviceId: 'cabi_premium' },
      { id: 'pt-karen', zone: 'Karen Hub & Galleria', lat: -1.3340, lng: 36.7115, intensity: 0.58, activeRequests: 41, availableDrivers: 38, serviceId: 'cabi_go' },
      { id: 'pt-roys', zone: 'TRM / Roysambu Thika Rd', lat: -1.2195, lng: 36.8886, intensity: 0.72, activeRequests: 79, availableDrivers: 54, serviceId: 'cabi_boda' },
    ],
  },
  mombasa: {
    name: 'Mombasa Coast',
    center: [-4.0435, 39.6682],
    points: [
      { id: 'pt-nyali', zone: 'Nyali Bridge & City Mall', lat: -4.0273, lng: 39.7136, intensity: 0.89, activeRequests: 78, availableDrivers: 41, serviceId: 'cabi_comfort' },
      { id: 'pt-mia', zone: 'Moi International Airport', lat: -4.0348, lng: 39.5942, intensity: 0.85, activeRequests: 64, availableDrivers: 36, serviceId: 'cabi_premium' },
      { id: 'pt-mbs-cbd', zone: 'Mombasa Island CBD', lat: -4.0619, lng: 39.6663, intensity: 0.79, activeRequests: 69, availableDrivers: 55, serviceId: 'cabi_go' },
      { id: 'pt-bamb', zone: 'Bamburi Beachfront', lat: -3.9876, lng: 39.7289, intensity: 0.65, activeRequests: 42, availableDrivers: 33, serviceId: 'cabi_boda' },
    ],
  },
  kisumu: {
    name: 'Kisumu Lakeside',
    center: [-0.0917, 34.7680],
    points: [
      { id: 'pt-ksm-cbd', zone: 'Kisumu Oginga Odinga St', lat: -0.1022, lng: 34.7617, intensity: 0.81, activeRequests: 54, availableDrivers: 37, serviceId: 'cabi_go' },
      { id: 'pt-ksm-air', zone: 'Kisumu International Airport', lat: -0.0861, lng: 34.7289, intensity: 0.74, activeRequests: 39, availableDrivers: 24, serviceId: 'cabi_comfort' },
      { id: 'pt-milim', zone: 'Milimani & Dunga Hill', lat: -0.1194, lng: 34.7501, intensity: 0.66, activeRequests: 31, availableDrivers: 28, serviceId: 'cabi_boda' },
    ],
  },
};

export const HeatMapAnalytics: React.FC = () => {
  const [cityKey, setCityKey] = useState<'nairobi' | 'mombasa' | 'kisumu'>('nairobi');
  const [points, setPoints] = useState<HeatPoint[]>(CITY_CENTERS.nairobi.points);
  const [type, setType] = useState<'DEMAND' | 'SUPPLY'>('DEMAND');
  const [serviceId, setServiceId] = useState<string>('ALL');
  const [loading, setLoading] = useState(false);
  const [services, setServices] = useState<any[]>(DEFAULT_SERVICES);

  useEffect(() => {
    adminService
      .getServices()
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) {
          setServices([{ id: 'ALL', name: 'All Services' }, ...data]);
        }
      })
      .catch(() => {
        setServices(DEFAULT_SERVICES);
      });
  }, []);

  useEffect(() => {
    setLoading(true);
    const fallbackPoints = CITY_CENTERS[cityKey].points;
    adminService
      .getHeatMapData(type, serviceId)
      .then((data) => {
        if (Array.isArray(data) && data.length > 0 && cityKey === 'nairobi') {
          setPoints(
            data.map((p: any, idx: number) => ({
              id: p.id || `api-pt-${idx}`,
              zone: p.zone || `Cluster #${idx + 1}`,
              lat: p.lat,
              lng: p.lng,
              intensity: p.intensity || 0.7,
              activeRequests: p.activeRequests || Math.round((p.intensity || 0.7) * 120),
              availableDrivers: p.availableDrivers || Math.round((p.intensity || 0.7) * 70),
              serviceId: p.serviceId || serviceId,
            }))
          );
        } else {
          setPoints(
            serviceId === 'ALL'
              ? fallbackPoints
              : fallbackPoints.filter((pt) => pt.serviceId === serviceId)
          );
        }
      })
      .catch(() => {
        setPoints(
          serviceId === 'ALL'
            ? fallbackPoints
            : fallbackPoints.filter((pt) => pt.serviceId === serviceId)
        );
      })
      .finally(() => setLoading(false));
  }, [type, serviceId, cityKey]);

  const activeCity = CITY_CENTERS[cityKey];

  const stats = useMemo(() => {
    const totalRequests = points.reduce((acc, p) => acc + p.activeRequests, 0);
    const totalDrivers = points.reduce((acc, p) => acc + p.availableDrivers, 0);
    const ratio = totalDrivers > 0 ? (totalRequests / totalDrivers).toFixed(2) : '0.00';
    const hottest = [...points].sort((a, b) =>
      type === 'DEMAND' ? b.activeRequests - a.activeRequests : b.availableDrivers - a.availableDrivers
    )[0];
    const suggestedSurge = Number(ratio) >= 1.7 ? '1.6x' : Number(ratio) >= 1.3 ? '1.3x' : '1.0x';
    return { totalRequests, totalDrivers, ratio, hottest, suggestedSurge };
  }, [points, type]);

  const mapMarkers = useMemo(
    () =>
      points.map((p) => ({
        id: p.id,
        position: [p.lat, p.lng] as [number, number],
        type: (type === 'DEMAND' ? 'pickup' : 'driver') as 'pickup' | 'driver',
        popup: `${p.zone} • ${type === 'DEMAND' ? `${p.activeRequests} ride requests` : `${p.availableDrivers} online drivers`} (Intensity ${Math.round(p.intensity * 100)}%)`,
      })),
    [points, type]
  );

  return (
    <div className="space-y-6">
      <PageHeader
        category="Command Center"
        title="Heat Map Analytics"
        subtitle="Visualize live rider demand hotspots, driver supply density, and surge recommendations across operational cities."
        icon={<Whatshot className="text-amber-500" />}
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Select operational city"
              value={cityKey}
              onChange={(e) => setCityKey(e.target.value as any)}
              className="px-3 py-1.5 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white text-xs font-semibold focus:ring-1 focus:ring-amber-500 outline-none"
            >
              <option value="nairobi">Nairobi Metro</option>
              <option value="mombasa">Mombasa Coast</option>
              <option value="kisumu">Kisumu Lakeside</option>
            </select>

            <div className="relative">
              <select
                aria-label="Filter service type"
                value={serviceId}
                onChange={(e) => setServiceId(e.target.value)}
                className="appearance-none pl-3 pr-8 py-1.5 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white text-xs font-semibold focus:ring-1 focus:ring-amber-500 outline-none shadow-sm min-w-[140px]"
              >
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400">
                <FilterList style={{ fontSize: 15 }} />
              </div>
            </div>

            <div className="bg-[#0a0a0a] p-0.5 rounded-[3px] border border-white/10 flex">
              <button
                onClick={() => setType('DEMAND')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-[2px] text-xs font-semibold transition-all ${
                  type === 'DEMAND'
                    ? 'bg-gradient-to-r from-amber-500 to-amber-600 text-black font-bold shadow-sm shadow-amber-500/20'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <People style={{ fontSize: 15 }} />
                Demand
              </button>
              <button
                onClick={() => setType('SUPPLY')}
                className={`flex items-center gap-1.5 px-3 py-1 rounded-[2px] text-xs font-semibold transition-all ${
                  type === 'SUPPLY'
                    ? 'bg-gradient-to-r from-emerald-500 to-emerald-600 text-black font-bold shadow-sm'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <DirectionsCar style={{ fontSize: 15 }} />
                Supply
              </button>
            </div>
          </div>
        }
      />

      {/* Interactive Geospatial Map Container */}
      <div className="relative isolate z-0 h-[430px] bg-[#131722] rounded-[4px] border border-white/10 shadow-xl overflow-hidden">
        {loading && (
          <div className="absolute inset-0 bg-[#0a0a0a]/60 backdrop-blur-sm flex items-center justify-center z-[500]">
            <div className="flex flex-col items-center gap-2">
              <div className="w-8 h-8 border-4 border-amber-500/30 border-t-amber-500 rounded-full animate-spin" />
              <span className="text-white font-medium text-xs">Refreshing Geospatial Telemetry...</span>
            </div>
          </div>
        )}

        <CabiMap
          key={`${cityKey}-${type}-${serviceId}`}
          center={activeCity.center}
          zoom={12}
          markers={mapMarkers}
          height="100%"
        />

        {/* HUD Overlay */}
        <div className="absolute top-4 left-14 z-[400] pointer-events-none">
          <div className="bg-[#0a0a0a]/90 backdrop-blur px-3.5 py-2 rounded-[3px] border border-white/10 text-white font-mono text-[11px]">
            <div className="text-amber-400 font-bold uppercase">{activeCity.name} · {type} LAYER</div>
            <div className="text-slate-400 mt-0.5">
              LAT {activeCity.center[0].toFixed(4)} · LNG {activeCity.center[1].toFixed(4)}
            </div>
          </div>
        </div>

        <div className="absolute top-4 right-4 z-[400] pointer-events-none">
          <div className="bg-[#0a0a0a]/90 backdrop-blur px-4 py-2.5 rounded-[3px] border border-white/10 text-white text-right">
            <div className="text-[10px] text-slate-400 uppercase tracking-wider">Active Clusters</div>
            <div className="text-xl font-bold font-mono text-amber-400">{points.length} Hotspots</div>
            <div className="text-[11px] text-slate-300">
              {type === 'DEMAND' ? `${stats.totalRequests} live requests` : `${stats.totalDrivers} online drivers`}
            </div>
          </div>
        </div>
      </div>

      {/* Live Quick Analysis Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10">
          <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Peak {type === 'DEMAND' ? 'Demand' : 'Supply'} Corridor</span>
            <MyLocation style={{ fontSize: 16 }} className="text-amber-500" />
          </div>
          <div className="text-base font-bold text-white mt-2 truncate">
            {stats.hottest ? stats.hottest.zone : 'No active clusters'}
          </div>
          <div className="text-xs text-amber-400 mt-1">
            {stats.hottest
              ? `${stats.hottest.activeRequests} requests vs ${stats.hottest.availableDrivers} drivers`
              : 'Adjust service filter'}
          </div>
        </div>

        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10">
          <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Demand / Supply Ratio</span>
            <Speed style={{ fontSize: 16 }} className="text-emerald-400" />
          </div>
          <div className="text-2xl font-bold text-white mt-1.5 font-mono">{stats.ratio}x</div>
          <div className="text-xs text-slate-400 mt-0.5">
            {stats.totalRequests} rider requests / {stats.totalDrivers} online captains
          </div>
        </div>

        <div className="bg-[#131722] p-4 rounded-[4px] border border-white/10">
          <div className="flex items-center justify-between text-slate-400 text-[11px] font-semibold uppercase tracking-wider">
            <span>Recommended Surge Dispatch</span>
            <TrendingUp style={{ fontSize: 16 }} className="text-amber-400" />
          </div>
          <div className="text-2xl font-bold text-amber-400 mt-1.5 font-mono">{stats.suggestedSurge}</div>
          <div className="text-xs text-slate-400 mt-0.5">
            Auto-calibrated for {activeCity.name} equilibrium
          </div>
        </div>
      </div>

      {/* Hotspot Breakdown Table */}
      <div className="bg-[#131722] rounded-[4px] border border-white/10 overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 bg-[#0a0a0a]">
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">Regional Cluster Breakdown</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-300">
            <thead className="bg-white/[0.02] text-[11px] uppercase tracking-wider text-slate-400 border-b border-white/10">
              <tr>
                <th className="px-4 py-2.5">Hotspot Corridor</th>
                <th className="px-4 py-2.5">Coordinates</th>
                <th className="px-4 py-2.5">Active Requests</th>
                <th className="px-4 py-2.5">Online Drivers</th>
                <th className="px-4 py-2.5 text-right">Density Intensity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {points.map((pt) => (
                <tr key={pt.id} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-2.5 font-semibold text-white">{pt.zone}</td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-slate-400">
                    {pt.lat.toFixed(4)}, {pt.lng.toFixed(4)}
                  </td>
                  <td className="px-4 py-2.5 font-bold text-amber-400">{pt.activeRequests}</td>
                  <td className="px-4 py-2.5 font-bold text-emerald-400">{pt.availableDrivers}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{Math.round(pt.intensity * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
