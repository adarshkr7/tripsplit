'use client';

import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bike,
  Bus,
  Car,
  Clock,
  Edit3,
  Footprints,
  GripVertical,
  Plane,
  Plus,
  Sparkles,
  Train,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { PlaceAutocomplete, type PlaceSelection } from '@/components/PlaceAutocomplete';
import { RouteMap } from '@/components/RouteMap';
import { StopGuideDrawer } from '@/components/StopGuideDrawer';
import {
  TRAVEL_MODE_CONFIG,
  checkRouteScheduleSanity,
  estimateLegMetrics,
  formatDurationMins,
} from '@/lib/finance/haversine';
import { formatMinorToCurrency } from '@/lib/finance/splitter';
import type { TravelMode } from '@/lib/finance/types';
import type { Expense, RouteLeg, RouteStop } from '@/types/trip';

interface RouteTabProps {
  tripId?: string;
  baseCurrency: string;
  stops: RouteStop[];
  legs: RouteLeg[];
  expenses: Expense[];
  isClosed: boolean;
  onInsertStop: (params: {
    name: string;
    lat: number | null;
    lng: number | null;
    insertAfterIndex: number;
    modeFromPrev?: TravelMode;
    modeToNext?: TravelMode;
    stayDurationMins?: number | null;
    notes?: string;
  }) => Promise<void>;
  onUpdateStop: (
    stop: RouteStop,
    patch: Partial<
      Pick<
        RouteStop,
        'name' | 'lat' | 'lng' | 'arrival_at' | 'departure_at' | 'stay_duration_mins' | 'notes'
      >
    >
  ) => Promise<void>;
  onDeleteStop: (stopId: string) => Promise<void>;
  onReorderStops: (fromIndex: number, toIndex: number) => Promise<void>;
  onUpdateLegMode: (
    leg: RouteLeg | null,
    fromStop: RouteStop,
    toStop: RouteStop,
    mode: TravelMode
  ) => Promise<void>;
}

function ModeIcon({ mode, className = 'h-3.5 w-3.5' }: { mode: TravelMode; className?: string }) {
  switch (mode) {
    case 'train':
      return <Train className={className} />;
    case 'bus':
      return <Bus className={className} />;
    case 'flight':
      return <Plane className={className} />;
    case 'bike':
      return <Bike className={className} />;
    case 'walking':
      return <Footprints className={className} />;
    default:
      return <Car className={className} />;
  }
}

interface SortableStopCardProps {
  stop: RouteStop;
  index: number;
  totalStops: number;
  spendLabel?: string;
  isClosed: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onEdit: (stop: RouteStop) => void;
  onDelete: (stopId: string) => void;
  onOpenGuide: (cityName: string) => void;
}

function SortableStopCard({
  stop,
  index,
  totalStops,
  spendLabel,
  isClosed,
  onMoveUp,
  onMoveDown,
  onEdit,
  onDelete,
  onOpenGuide,
}: SortableStopCardProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: stop.id,
    disabled: isClosed,
  });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const roleBadge =
    index === 0 ? 'Origin' : index === totalStops - 1 ? 'Destination' : `Stop ${index}`;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`rounded-2xl border bg-white p-3.5 shadow-xs transition dark:bg-slate-900 ${
        isDragging
          ? 'z-30 border-indigo-400 shadow-lg ring-2 ring-indigo-100'
          : 'border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="flex items-start gap-2.5">
        {!isClosed && (
          <div className="flex flex-col items-center gap-0.5">
            <button
              type="button"
              {...attributes}
              {...listeners}
              aria-label={`Drag to reorder ${stop.name}`}
              className="cursor-grab touch-none rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing dark:hover:bg-slate-800"
            >
              <GripVertical className="h-4 w-4" />
            </button>
            <div className="flex gap-0.5">
              <button
                type="button"
                disabled={index === 0}
                onClick={onMoveUp}
                aria-label={`Move ${stop.name} up`}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25 dark:hover:bg-slate-800"
              >
                <ArrowUp className="h-3 w-3" />
              </button>
              <button
                type="button"
                disabled={index === totalStops - 1}
                onClick={onMoveDown}
                aria-label={`Move ${stop.name} down`}
                className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-25 dark:hover:bg-slate-800"
              >
                <ArrowDown className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}

        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-xs font-bold text-white">
          {index + 1}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 sm:text-base">
              {stop.name}
            </h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {roleBadge}
            </span>
            {stop.stay_duration_mins != null && stop.stay_duration_mins > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                <Clock className="h-3 w-3" />
                Stay {formatDurationMins(stop.stay_duration_mins)}
              </span>
            )}
            {spendLabel && (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
                Spend: {spendLabel}
              </span>
            )}
          </div>

          {(stop.arrival_at || stop.departure_at) && (
            <p className="mt-1 text-[11px] text-slate-500">
              {stop.arrival_at ? `Arr: ${new Date(stop.arrival_at).toLocaleString()}` : ''}
              {stop.arrival_at && stop.departure_at ? ' • ' : ''}
              {stop.departure_at ? `Dep: ${new Date(stop.departure_at).toLocaleString()}` : ''}
            </p>
          )}

          {stop.notes && (
            <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
              {stop.notes}
            </p>
          )}

          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenGuide(stop.name)}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:bg-indigo-950 dark:text-indigo-300"
            >
              <Sparkles className="h-3 w-3" />
              Places & Food
            </button>

            {!isClosed && (
              <>
                <button
                  type="button"
                  onClick={() => onEdit(stop)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  <Edit3 className="h-3 w-3" />
                  Edit
                </button>
                {totalStops > 2 && (
                  <button
                    type="button"
                    onClick={() => onDelete(stop.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900"
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RouteTab({
  tripId,
  baseCurrency,
  stops,
  legs,
  expenses,
  isClosed,
  onInsertStop,
  onUpdateStop,
  onDeleteStop,
  onReorderStops,
  onUpdateLegMode,
}: RouteTabProps) {
  const [guideCity, setGuideCity] = useState<string | null>(null);
  const [insertModalAfterIdx, setInsertModalAfterIdx] = useState<number | null>(null);
  const [newPlace, setNewPlace] = useState<PlaceSelection>({ name: '', lat: null, lng: null });
  const [newModePrev, setNewModePrev] = useState<TravelMode>('car');
  const [newModeNext, setNewModeNext] = useState<TravelMode>('car');
  const [newStayHours, setNewStayHours] = useState('4');
  const [newNotes, setNewNotes] = useState('');
  const [savingStop, setSavingStop] = useState(false);

  const [editingStop, setEditingStop] = useState<RouteStop | null>(null);
  const [editPlace, setEditPlace] = useState<PlaceSelection>({ name: '', lat: null, lng: null });
  const [editStayHours, setEditStayHours] = useState('');
  const [editArrival, setEditArrival] = useState('');
  const [editDeparture, setEditDeparture] = useState('');
  const [editNotes, setEditNotes] = useState('');

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } })
  );

  const spendByStop = useMemo(() => {
    const sums = new Map<string, number>();
    for (const e of expenses) {
      if (!e.stop_id) continue;
      sums.set(e.stop_id, (sums.get(e.stop_id) ?? 0) + e.amount_minor);
    }
    const labels: Record<string, string> = {};
    for (const [id, minor] of sums.entries()) {
      labels[id] = formatMinorToCurrency(minor, baseCurrency);
    }
    return labels;
  }, [expenses, baseCurrency]);

  const scheduleWarnings = useMemo(() => checkRouteScheduleSanity(stops, legs), [stops, legs]);

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = stops.findIndex((s) => s.id === active.id);
    const newIndex = stops.findIndex((s) => s.id === over.id);
    if (oldIndex !== -1 && newIndex !== -1) {
      onReorderStops(oldIndex, newIndex);
    }
  }

  function openEditModal(stop: RouteStop) {
    setEditingStop(stop);
    setEditPlace({ name: stop.name, lat: stop.lat, lng: stop.lng });
    setEditStayHours(
      stop.stay_duration_mins != null
        ? String(Math.round((stop.stay_duration_mins / 60) * 10) / 10)
        : ''
    );
    setEditArrival(stop.arrival_at ? stop.arrival_at.slice(0, 16) : '');
    setEditDeparture(stop.departure_at ? stop.departure_at.slice(0, 16) : '');
    setEditNotes(stop.notes ?? '');
  }

  async function submitInsertStop(e: React.FormEvent) {
    e.preventDefault();
    if (insertModalAfterIdx === null || !newPlace.name.trim()) return;
    setSavingStop(true);
    const stayMins = newStayHours.trim() ? Math.round(Number(newStayHours) * 60) : null;
    await onInsertStop({
      name: newPlace.name.trim(),
      lat: newPlace.lat,
      lng: newPlace.lng,
      insertAfterIndex: insertModalAfterIdx,
      modeFromPrev: newModePrev,
      modeToNext: newModeNext,
      stayDurationMins: Number.isFinite(stayMins) ? stayMins : null,
      notes: newNotes.trim(),
    });
    setSavingStop(false);
    setInsertModalAfterIdx(null);
    setNewPlace({ name: '', lat: null, lng: null });
    setNewNotes('');
  }

  async function submitEditStop(e: React.FormEvent) {
    e.preventDefault();
    if (!editingStop || !editPlace.name.trim()) return;
    setSavingStop(true);
    const stayMins = editStayHours.trim() ? Math.round(Number(editStayHours) * 60) : null;
    await onUpdateStop(editingStop, {
      name: editPlace.name.trim(),
      lat: editPlace.lat,
      lng: editPlace.lng,
      stay_duration_mins: Number.isFinite(stayMins) ? stayMins : null,
      arrival_at: editArrival ? new Date(editArrival).toISOString() : null,
      departure_at: editDeparture ? new Date(editDeparture).toISOString() : null,
      notes: editNotes.trim(),
    });
    setSavingStop(false);
    setEditingStop(null);
  }

  let totalKm = 0;
  let totalTravelMins = 0;
  for (let i = 0; i < stops.length - 1; i += 1) {
    const from = stops[i];
    const to = stops[i + 1];
    const leg = legs.find((l) => l.from_stop_id === from.id && l.to_stop_id === to.id);
    const mode = leg?.travel_mode ?? 'car';
    const est = estimateLegMetrics(from, to, mode);
    totalKm += leg?.distance_km ?? est.distanceKm ?? 0;
    totalTravelMins += leg?.duration_mins ?? est.durationMins ?? 0;
  }

  return (
    <div className="space-y-5">
      <RouteMap
        stops={stops}
        legs={legs}
        spendByStop={spendByStop}
        onSelectStop={(id) => {
          const s = stops.find((item) => item.id === id);
          if (s) setGuideCity(s.name);
        }}
      />

      {scheduleWarnings.length > 0 && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <p className="flex items-center gap-1.5 font-bold">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            Schedule Sanity Check ({scheduleWarnings.length})
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[11px]">
            {scheduleWarnings.map((w, idx) => (
              <li key={`${w.targetId}-${idx}`}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3 text-slate-700 dark:text-slate-300">
          <span>
            <strong className="text-slate-900 dark:text-white">{stops.length}</strong> stops
          </span>
          <span>•</span>
          <span>
            Est. Distance: <strong className="text-slate-900 dark:text-white">{Math.round(totalKm)} km</strong>
          </span>
          <span>•</span>
          <span>
            Total Transit (incl. buffers):{' '}
            <strong className="text-slate-900 dark:text-white">{formatDurationMins(totalTravelMins)}</strong>
          </span>
        </div>

        {!isClosed && (
          <button
            type="button"
            onClick={() => setInsertModalAfterIdx(stops.length - 1)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Stop at End
          </button>
        )}
      </div>

      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
        <SortableContext items={stops.map((s) => s.id)} strategy={verticalListSortingStrategy}>
          <div className="space-y-2">
            {stops.map((stop, idx) => {
              const nextStop = idx + 1 < stops.length ? stops[idx + 1] : null;
              const leg = nextStop
                ? legs.find((l) => l.from_stop_id === stop.id && l.to_stop_id === nextStop.id) ??
                  null
                : null;
              const currentMode: TravelMode = leg?.travel_mode ?? 'car';
              const modeCfg = TRAVEL_MODE_CONFIG[currentMode];
              const est = nextStop
                ? estimateLegMetrics(stop, nextStop, currentMode)
                : { distanceKm: null, durationMins: null, boardingBufferMins: 0 };
              const dist = leg?.distance_km ?? est.distanceKm;
              const dur = leg?.duration_mins ?? est.durationMins;

              return (
                <div key={stop.id}>
                  <SortableStopCard
                    stop={stop}
                    index={idx}
                    totalStops={stops.length}
                    spendLabel={spendByStop[stop.id]}
                    isClosed={isClosed}
                    onMoveUp={() => onReorderStops(idx, Math.max(0, idx - 1))}
                    onMoveDown={() => onReorderStops(idx, Math.min(stops.length - 1, idx + 1))}
                    onEdit={openEditModal}
                    onDelete={onDeleteStop}
                    onOpenGuide={setGuideCity}
                  />

                  {nextStop && (
                    <div className="relative ml-6 flex flex-wrap items-center justify-between gap-2 border-l-2 border-dashed border-indigo-200 py-2.5 pl-5 dark:border-indigo-800">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-white"
                          style={{ backgroundColor: modeCfg.color }}
                        >
                          <ModeIcon mode={currentMode} />
                          <select
                            aria-label={`Travel mode from ${stop.name} to ${nextStop.name}`}
                            disabled={isClosed}
                            value={currentMode}
                            onChange={(e) =>
                              onUpdateLegMode(leg, stop, nextStop, e.target.value as TravelMode)
                            }
                            className="cursor-pointer bg-transparent text-[11px] font-semibold text-white outline-none"
                          >
                            {Object.entries(TRAVEL_MODE_CONFIG).map(([m, cfg]) => (
                              <option key={m} value={m} className="text-slate-900">
                                {cfg.label}
                              </option>
                            ))}
                          </select>
                        </span>

                        {dist != null && (
                          <span
                            title={
                              modeCfg.boardingBufferMins > 0
                                ? `Includes +${modeCfg.boardingBufferMins}m ${modeCfg.label} boarding/check-in buffer`
                                : undefined
                            }
                            className="text-xs font-medium text-slate-600 dark:text-slate-400"
                          >
                            {dist} km • {formatDurationMins(dur)}
                            {modeCfg.boardingBufferMins > 0 && (
                              <span className="ml-1 text-[10px] text-slate-400">
                                (+{modeCfg.boardingBufferMins}m buffer)
                              </span>
                            )}
                          </span>
                        )}
                      </div>

                      {!isClosed && (
                        <button
                          type="button"
                          onClick={() => setInsertModalAfterIdx(idx)}
                          className="inline-flex items-center gap-1 rounded-lg border border-dashed border-indigo-300 bg-indigo-50/60 px-2.5 py-1 text-[11px] font-semibold text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300"
                        >
                          <Plus className="h-3 w-3" />
                          Insert stop here
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </SortableContext>
      </DndContext>

      {/* Insert Stop Modal */}
      {insertModalAfterIdx !== null && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl dark:bg-slate-900 sm:rounded-3xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {insertModalAfterIdx < stops.length - 1
                ? `Insert Stop Between ${stops[insertModalAfterIdx]?.name} & ${
                    stops[insertModalAfterIdx + 1]?.name
                  }`
                : 'Add New Destination Stop'}
            </h3>

            <form onSubmit={submitInsertStop} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Stop Name
                </label>
                <PlaceAutocomplete
                  required
                  value={newPlace.name}
                  onChange={setNewPlace}
                  placeholder="e.g., Ajmer"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Arrival Travel Mode
                  </label>
                  <select
                    value={newModePrev}
                    onChange={(e) => setNewModePrev(e.target.value as TravelMode)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800"
                  >
                    {Object.entries(TRAVEL_MODE_CONFIG).map(([m, cfg]) => (
                      <option key={m} value={m}>
                        {cfg.label}
                      </option>
                    ))}
                  </select>
                </div>

                {insertModalAfterIdx < stops.length - 1 && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Next Leg Mode
                    </label>
                    <select
                      value={newModeNext}
                      onChange={(e) => setNewModeNext(e.target.value as TravelMode)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800"
                    >
                      {Object.entries(TRAVEL_MODE_CONFIG).map(([m, cfg]) => (
                        <option key={m} value={m}>
                          {cfg.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Planned Stay (hours)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={newStayHours}
                  onChange={(e) => setNewStayHours(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Things to see, pickup spot..."
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setInsertModalAfterIdx(null)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStop}
                  className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                >
                  {savingStop ? 'Saving...' : 'Insert Stop'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Stop Modal */}
      {editingStop && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-xs sm:items-center sm:p-4">
          <div className="w-full max-w-md rounded-t-3xl bg-white p-6 shadow-2xl dark:bg-slate-900 sm:rounded-3xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Edit Stop Details
            </h3>
            <form onSubmit={submitEditStop} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Stop Name
                </label>
                <PlaceAutocomplete
                  required
                  value={editPlace.name}
                  onChange={setEditPlace}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Arrival Date/Time
                  </label>
                  <input
                    type="datetime-local"
                    value={editArrival}
                    onChange={(e) => setEditArrival(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Departure Date/Time
                  </label>
                  <input
                    type="datetime-local"
                    value={editDeparture}
                    onChange={(e) => setEditDeparture(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Stay Duration (hours)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={editStayHours}
                  onChange={(e) => setEditStayHours(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Notes
                </label>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm outline-none dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingStop(null)}
                  className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStop}
                  className="flex-1 rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white disabled:opacity-60"
                >
                  {savingStop ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <StopGuideDrawer cityName={guideCity} tripId={tripId} onClose={() => setGuideCity(null)} />
    </div>
  );
}
