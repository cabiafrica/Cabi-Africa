import React, { useState, useEffect, useMemo } from 'react';
import { adminService } from '../../services/adminService';
import { PageHeader } from '../common/PageHeader';
import CabiMap from '../CabiMap';
import {
  Flight,
  TrendingUp,
  Add,
  Edit,
  Delete,
  Layers,
  CheckCircle,
  Close,
  Save
} from '@mui/icons-material';

interface Props {
  type: 'SURGE' | 'AIRPORT';
}

interface ZoneRecord {
  id: string;
  name: string;
  type: 'SURGE' | 'AIRPORT';
  lat: number;
  lng: number;
  radiusKm: number;
  multiplier?: number;
  queueCapacity?: number;
  airportFeeKes?: number;
  isActive: boolean;
}

const DEFAULT_SURGE_ZONES: ZoneRecord[] = [
  {
    id: 'SRG-NRB-01',
    name: 'Nairobi CBD Core Peak',
    type: 'SURGE',
    lat: -1.2864,
    lng: 36.8235,
    radiusKm: 3.5,
    multiplier: 1.5,
    isActive: true,
  },
  {
    id: 'SRG-NRB-02',
    name: 'Westlands & Sarit Evening Belt',
    type: 'SURGE',
    lat: -1.2648,
    lng: 36.8045,
    radiusKm: 4.0,
    multiplier: 1.8,
    isActive: true,
  },
  {
    id: 'SRG-NRB-03',
    name: 'Upper Hill Financial District',
    type: 'SURGE',
    lat: -1.2994,
    lng: 36.8156,
    radiusKm: 2.5,
    multiplier: 1.6,
    isActive: true,
  },
  {
    id: 'SRG-NRB-04',
    name: 'Kilimani & Yaya Corridor',
    type: 'SURGE',
    lat: -1.2926,
    lng: 36.7878,
    radiusKm: 3.0,
    multiplier: 1.4,
    isActive: false,
  },
];

const DEFAULT_AIRPORT_ZONES: ZoneRecord[] = [
  {
    id: 'AIR-NBO-01',
    name: 'JKIA Terminal 1A–1E Staging Queue',
    type: 'AIRPORT',
    lat: -1.3192,
    lng: 36.9278,
    radiusKm: 4.5,
    queueCapacity: 120,
    airportFeeKes: 250,
    isActive: true,
  },
  {
    id: 'AIR-WIL-02',
    name: 'Wilson Airport Domestic Geofence',
    type: 'AIRPORT',
    lat: -1.3217,
    lng: 36.8148,
    radiusKm: 2.0,
    queueCapacity: 45,
    airportFeeKes: 150,
    isActive: true,
  },
  {
    id: 'AIR-MBA-03',
    name: 'Moi International Airport (Mombasa)',
    type: 'AIRPORT',
    lat: -4.0348,
    lng: 39.5942,
    radiusKm: 3.5,
    queueCapacity: 70,
    airportFeeKes: 200,
    isActive: true,
  },
  {
    id: 'AIR-KIS-04',
    name: 'Kisumu International Airport Queue',
    type: 'AIRPORT',
    lat: -0.0861,
    lng: 34.7289,
    radiusKm: 2.5,
    queueCapacity: 40,
    airportFeeKes: 150,
    isActive: true,
  },
];

export const ZoneManagement: React.FC<Props> = ({ type }) => {
  const [zones, setZones] = useState<ZoneRecord[]>([]);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingZone, setEditingZone] = useState<ZoneRecord | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Modal Form Strings (natural numbers, no leading zeroes)
  const [nameInput, setNameInput] = useState('');
  const [latInput, setLatInput] = useState('-1.2921');
  const [lngInput, setLngInput] = useState('36.8219');
  const [radiusInput, setRadiusInput] = useState('3');
  const [multiplierInput, setMultiplierInput] = useState('1.5');
  const [queueCapInput, setQueueCapInput] = useState('50');
  const [airportFeeInput, setAirportFeeInput] = useState('200');
  const [activeInput, setActiveInput] = useState(true);

  useEffect(() => {
    setLoading(true);
    const fallback = type === 'SURGE' ? DEFAULT_SURGE_ZONES : DEFAULT_AIRPORT_ZONES;
    adminService
      .getZones(type)
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) {
          const normalized = data.map((z: any, i: number) => ({
            id: z.id || `${type}-${i + 1}`,
            name: z.name || 'Unnamed Zone',
            type,
            lat: z.lat ?? -1.2921,
            lng: z.lng ?? 36.8219,
            radiusKm: z.radiusKm ?? 3,
            multiplier: z.multiplier ?? 1.5,
            queueCapacity: z.queueCapacity ?? 50,
            airportFeeKes: z.airportFeeKes ?? 200,
            isActive: z.isActive ?? true,
          }));
          setZones(normalized);
          setSelectedZoneId(normalized[0].id);
        } else {
          setZones(fallback);
          setSelectedZoneId(fallback[0].id);
        }
      })
      .catch(() => {
        setZones(fallback);
        setSelectedZoneId(fallback[0].id);
      })
      .finally(() => setLoading(false));
  }, [type]);

  const selectedZone = useMemo(
    () => zones.find((z) => z.id === selectedZoneId) || zones[0] || null,
    [zones, selectedZoneId]
  );

  const openCreateModal = () => {
    setEditingZone(null);
    setNameInput('');
    setLatInput('-1.2921');
    setLngInput('36.8219');
    setRadiusInput('3');
    setMultiplierInput('1.5');
    setQueueCapInput('60');
    setAirportFeeInput('200');
    setActiveInput(true);
    setModalOpen(true);
  };

  const openEditModal = (z: ZoneRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingZone(z);
    setNameInput(z.name);
    setLatInput(String(z.lat));
    setLngInput(String(z.lng));
    setRadiusInput(String(z.radiusKm));
    setMultiplierInput(String(z.multiplier ?? 1.5));
    setQueueCapInput(String(z.queueCapacity ?? 50));
    setAirportFeeInput(String(z.airportFeeKes ?? 200));
    setActiveInput(z.isActive);
    setModalOpen(true);
  };

  const handleSaveZone = () => {
    if (!nameInput.trim()) return;

    const record: ZoneRecord = {
      id: editingZone ? editingZone.id : `${type === 'SURGE' ? 'SRG' : 'AIR'}-${Date.now().toString().slice(-4)}`,
      name: nameInput.trim(),
      type,
      lat: parseFloat(latInput) || -1.2921,
      lng: parseFloat(lngInput) || 36.8219,
      radiusKm: Math.max(0.5, parseFloat(radiusInput) || 3),
      multiplier: type === 'SURGE' ? Math.max(1, parseFloat(multiplierInput) || 1.5) : undefined,
      queueCapacity: type === 'AIRPORT' ? Math.max(5, parseInt(queueCapInput, 10) || 50) : undefined,
      airportFeeKes: type === 'AIRPORT' ? Math.max(0, parseInt(airportFeeInput, 10) || 200) : undefined,
      isActive: activeInput,
    };

    if (editingZone) {
      setZones((prev) => prev.map((z) => (z.id === editingZone.id ? record : z)));
      setNotice(`Updated ${type.toLowerCase()} zone "${record.name}".`);
    } else {
      setZones((prev) => [record, ...prev]);
      setSelectedZoneId(record.id);
      setNotice(`Created new ${type.toLowerCase()} zone "${record.name}".`);
    }
    setModalOpen(false);
    setTimeout(() => setNotice(null), 3500);
  };

  const handleDeleteZone = (z: ZoneRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    setZones((prev) => {
      const next = prev.filter((item) => item.id !== z.id);
      if (selectedZoneId === z.id) {
        setSelectedZoneId(next[0]?.id || null);
      }
      return next;
    });
    setNotice(`Removed zone "${z.name}".`);
    setTimeout(() => setNotice(null), 3500);
  };

  const title = type === 'SURGE' ? 'Surge Zones' : 'Airport Zones';
  const description =
    type === 'SURGE'
      ? 'Define high-demand geofenced areas with dynamic pricing multipliers and real-time map preview.'
      : 'Manage airport pickup geofences, staging queue capacities, and airport surcharge fees.';
  const icon =
    type === 'SURGE' ? (
      <TrendingUp className="w-5 h-5 text-amber-500" />
    ) : (
      <Flight className="w-5 h-5 text-amber-500" />
    );

  const mapCenter: [number, number] = selectedZone ? [selectedZone.lat, selectedZone.lng] : [-1.2921, 36.8219];
  const mapMarkers = zones.map((z) => ({
    id: z.id,
    position: [z.lat, z.lng] as [number, number],
    type: (z.type === 'SURGE' ? 'pickup' : 'custom') as 'pickup' | 'custom',
    popup:
      z.type === 'SURGE'
        ? `${z.name} · ${z.multiplier}x Surge (${z.radiusKm}km radius)`
        : `${z.name} · Cap ${z.queueCapacity} drivers · KES ${z.airportFeeKes} fee`,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        category="Growth & Platform"
        title={title}
        subtitle={description}
        icon={icon}
        badge={
          <span className="px-2.5 py-1 rounded-[3px] bg-amber-500/10 text-amber-400 border border-amber-500/20 text-xs font-semibold">
            {zones.filter((z) => z.isActive).length} Active Zones
          </span>
        }
        actions={
          <button
            onClick={openCreateModal}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-[3px] text-xs font-bold bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black shadow-sm shadow-amber-500/20"
          >
            <Add fontSize="small" />
            <span>Create New Zone</span>
          </button>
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

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Live Interactive Map Panel */}
        <div className="lg:col-span-2 bg-[#131722] rounded-[4px] border border-white/10 h-[440px] relative isolate z-0 overflow-hidden">
          <CabiMap
            key={`${type}-${selectedZone?.id || 'default'}-${zones.length}`}
            center={mapCenter}
            zoom={13}
            markers={mapMarkers}
            height="100%"
          />
          {selectedZone && (
            <div className="absolute bottom-4 left-4 z-[400] bg-[#0a0a0a]/90 backdrop-blur border border-white/10 px-4 py-2.5 rounded-[3px] text-xs">
              <div className="text-amber-400 font-bold">{selectedZone.name}</div>
              <div className="text-slate-400 font-mono text-[11px] mt-0.5">
                {selectedZone.lat.toFixed(4)}, {selectedZone.lng.toFixed(4)} · Radius {selectedZone.radiusKm}km
              </div>
            </div>
          )}
        </div>

        {/* Zones List Panel */}
        <div className="bg-[#131722] shadow-sm rounded-[4px] border border-white/10 overflow-hidden flex flex-col h-[440px]">
          <div className="px-4 py-3 border-b border-white/10 bg-[#0a0a0a] flex items-center justify-between">
            <h3 className="font-bold text-white text-xs uppercase tracking-wider">Defined {title} ({zones.length})</h3>
          </div>

          <div className="overflow-y-auto flex-1 p-2.5 space-y-2">
            {loading ? (
              <div className="text-center py-8 text-gray-400 text-xs">Loading zones...</div>
            ) : zones.length === 0 ? (
              <div className="text-center py-8 text-gray-500 text-xs">No zones defined. Click "Create New Zone" to add one.</div>
            ) : (
              zones.map((z) => {
                const isSelected = selectedZone?.id === z.id;
                return (
                  <div
                    key={z.id}
                    onClick={() => setSelectedZoneId(z.id)}
                    className={`p-3 rounded-[4px] border transition-all cursor-pointer ${
                      isSelected
                        ? 'bg-amber-500/10 border-amber-500/50'
                        : 'bg-[#0a0a0a] border-white/10 hover:border-amber-500/30'
                    }`}
                  >
                    <div className="flex justify-between items-start gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Layers fontSize="small" className={isSelected ? 'text-amber-400' : 'text-slate-400'} />
                        <div className="min-w-0">
                          <h4 className="text-xs font-bold text-white truncate">{z.name}</h4>
                          <p className="text-[10px] text-slate-400 font-mono">
                            {z.id} • {z.radiusKm}km
                          </p>
                        </div>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button
                          onClick={(e) => openEditModal(z, e)}
                          title="Edit Zone"
                          className="p-1.5 bg-white/5 hover:bg-amber-500/20 rounded-[3px] text-slate-300 hover:text-amber-400 transition-colors"
                        >
                          <Edit style={{ fontSize: 14 }} />
                        </button>
                        <button
                          onClick={(e) => handleDeleteZone(z, e)}
                          title="Delete Zone"
                          className="p-1.5 bg-white/5 hover:bg-rose-500/20 rounded-[3px] text-slate-300 hover:text-rose-400 transition-colors"
                        >
                          <Delete style={{ fontSize: 14 }} />
                        </button>
                      </div>
                    </div>

                    <div className="mt-2.5 flex items-center justify-between text-[11px]">
                      <span
                        className={`px-2 py-0.5 rounded-[2px] text-[10px] font-bold ${
                          z.isActive
                            ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                            : 'bg-white/5 text-slate-400 border border-white/10'
                        }`}
                      >
                        {z.isActive ? 'ACTIVE' : 'PAUSED'}
                      </span>

                      {type === 'SURGE' ? (
                        <span className="font-mono font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 px-2 py-0.5 rounded-[2px]">
                          {z.multiplier}x Multiplier
                        </span>
                      ) : (
                        <span className="font-mono font-bold text-amber-400">
                          Cap {z.queueCapacity} · KES {z.airportFeeKes}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Create / Edit Zone Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-[#131722] border border-white/10 rounded-[4px] max-w-md w-full p-6 space-y-4 text-white shadow-2xl">
            <div className="flex justify-between items-center border-b border-white/10 pb-3">
              <h3 className="text-base font-bold text-amber-400">
                {editingZone ? `Edit ${type === 'SURGE' ? 'Surge' : 'Airport'} Zone` : `Create ${type === 'SURGE' ? 'Surge' : 'Airport'} Zone`}
              </h3>
              <button onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-white">
                <Close fontSize="small" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-slate-400 font-semibold mb-1">Zone Name *</label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder={type === 'SURGE' ? 'e.g. Two Rivers Mall Peak' : 'e.g. Eldoret International Airport'}
                  className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 font-semibold mb-1">Center Latitude</label>
                  <input
                    type="text"
                    value={latInput}
                    onChange={(e) => setLatInput(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white font-mono outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 font-semibold mb-1">Center Longitude</label>
                  <input
                    type="text"
                    value={lngInput}
                    onChange={(e) => setLngInput(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white font-mono outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 font-semibold mb-1">Geofence Radius (km)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={radiusInput}
                    onChange={(e) => setRadiusInput(e.target.value.replace(/[^0-9.]/g, '').replace(/^0+(?=\d)/, ''))}
                    className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-white font-mono font-bold outline-none focus:border-amber-500"
                  />
                </div>

                {type === 'SURGE' ? (
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Surge Multiplier (x)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={multiplierInput}
                      onChange={(e) => setMultiplierInput(e.target.value.replace(/[^0-9.]/g, '').replace(/^0+(?=\d)/, ''))}
                      className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-amber-400 font-mono font-bold outline-none focus:border-amber-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-slate-400 font-semibold mb-1">Queue Capacity (Drivers)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={queueCapInput}
                      onChange={(e) => setQueueCapInput(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''))}
                      className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-amber-400 font-mono font-bold outline-none focus:border-amber-500"
                    />
                  </div>
                )}
              </div>

              {type === 'AIRPORT' && (
                <div>
                  <label className="block text-slate-400 font-semibold mb-1">Airport Pickup Fee (KES)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={airportFeeInput}
                    onChange={(e) => setAirportFeeInput(e.target.value.replace(/[^0-9]/g, '').replace(/^0+(?=\d)/, ''))}
                    className="w-full px-3 py-2 bg-[#0a0a0a] border border-white/10 rounded-[3px] text-amber-400 font-mono font-bold outline-none focus:border-amber-500"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={activeInput}
                  onChange={(e) => setActiveInput(e.target.checked)}
                  className="rounded border-white/20 text-amber-500 bg-[#0a0a0a]"
                />
                <span className="text-slate-300 font-semibold">Activate zone immediately</span>
              </label>
            </div>

            <div className="flex justify-end gap-2.5 pt-2 border-t border-white/10">
              <button onClick={() => setModalOpen(false)} className="px-4 py-2 text-xs text-slate-400 hover:text-white">
                Cancel
              </button>
              <button
                onClick={handleSaveZone}
                className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold bg-gradient-to-r from-amber-500 to-amber-600 text-black rounded-[3px]"
              >
                <Save style={{ fontSize: 15 }} />
                Save Zone
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
