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
  Train,
  Trash2,
  X,
} from 'lucide-react';
import dynamic from 'next/dynamic';
import { useMemo, useRef, useState } from 'react';
import { PlaceAutocomplete, type PlaceSelection } from '@/components/PlaceAutocomplete';
import { ActionCircleButton, NestedStatTile } from '@/components/ui/Primitives';
import { useDialogA11y } from '@/hooks/useDialogA11y';

const RouteMap = dynamic(() => import('@/components/RouteMap').then((m) => m.RouteMap), {
  ssr: false,
  loading: () => <div className="h-52 w-full animate-pulse rounded-[24px] bg-[#222225] sm:h-80" />,
});

const StopGuideDrawer = dynamic(
  () => import('@/components/StopGuideDrawer').then((m) => m.StopGuideDrawer),
  { ssr: false }
);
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
  hasWarning: boolean;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onEdit: (stop: RouteStop) => void;
  onDelete: (stopId: string) => void;
  onOpenGuide: (stop: RouteStop) => void;
}

function SortableStopCard({
  stop,
  index,
  totalStops,
  spendLabel,
  isClosed,
  hasWarning,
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
  const timeStamp = stop.arrival_at
    ? new Date(stop.arrival_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : `Stop 0${index + 1}`;
  const isHighlightedStop = index === 1;

  return (
    <div ref={setNodeRef} style={style} className="grid grid-cols-12 items-start gap-2.5 sm:gap-4">
      {/* Left Monospace Timestamp Column (Desktop sm+ only; mobile displays inline inside card) */}
      <div className="hidden pt-4 text-right sm:col-span-2 sm:block">
        <span
          className={`inline-block rounded-full px-2.5 py-1 font-mono-tech text-[11px] font-semibold ${
            isHighlightedStop
              ? 'bg-[#BCEBF3] text-[#141416]'
              : 'text-[#9B9BA3]'
          }`}
        >
          {timeStamp}
        </span>
      </div>

      {/* Right Dark Charcoal Stop Card (Full width on mobile) */}
      <div
        className={`col-span-12 rounded-[22px] bg-[#222225] p-3.5 transition sm:col-span-10 sm:rounded-[24px] sm:p-4 ${
          isDragging ? 'z-30 ring-2 ring-[#BCEBF3]' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex min-w-0 items-start gap-2.5">
            {!isClosed && (
              <div className="flex flex-col items-center gap-0.5 pt-0.5">
                <button
                  type="button"
                  {...attributes}
                  {...listeners}
                  aria-label={`Drag to reorder ${stop.name}`}
                  className="cursor-grab touch-none rounded-lg p-1 text-[#9B9BA3] hover:bg-[#2C2C30] hover:text-white active:cursor-grabbing"
                >
                  <GripVertical className="h-4 w-4" />
                </button>
                <div className="flex gap-0.5">
                  <button
                    type="button"
                    disabled={index === 0}
                    onClick={onMoveUp}
                    aria-label={`Move ${stop.name} up`}
                    className="rounded p-0.5 text-[#9B9BA3] hover:bg-[#2C2C30] hover:text-white disabled:opacity-25"
                  >
                    <ArrowUp className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    disabled={index === totalStops - 1}
                    onClick={onMoveDown}
                    aria-label={`Move ${stop.name} down`}
                    className="rounded p-0.5 text-[#9B9BA3] hover:bg-[#2C2C30] hover:text-white disabled:opacity-25"
                  >
                    <ArrowDown className="h-3 w-3" />
                  </button>
                </div>
              </div>
            )}

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[#FA6754] font-display text-xs font-bold text-[#141416]">
                  {index + 1}
                </span>
                <h3 className="break-words font-display text-base font-bold uppercase tracking-tight text-white">
                  {stop.name}
                </h3>
                <span className="rounded-md bg-[#2C2C30] px-2 py-0.5 font-mono-tech text-[10px] font-semibold uppercase text-[#9B9BA3]">
                  {roleBadge}
                </span>
                {(stop.lat == null || stop.lng == null) && (
                  <span className="rounded-full bg-[#2C2C30] border border-white/15 px-2 py-0.5 font-mono-tech text-[10px] font-medium text-[#FCD866]">
                    Not pinned on map
                  </span>
                )}
                <span
                  className={`rounded-full px-2 py-0.5 font-mono-tech text-[10px] font-semibold sm:hidden ${
                    isHighlightedStop ? 'bg-[#BCEBF3] text-[#141416]' : 'bg-[#2C2C30] text-[#9B9BA3]'
                  }`}
                >
                  {timeStamp}
                </span>
              </div>

              {stop.notes && (
                <p className="mt-1.5 font-mono-tech text-xs leading-relaxed text-[#9B9BA3]">
                  {stop.notes}
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {stop.stay_duration_mins != null && stop.stay_duration_mins > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#7B7FF6] px-2.5 py-0.5 font-mono-tech text-[11px] font-semibold text-[#141416]">
                    <Clock className="h-3 w-3" />
                    Stay {formatDurationMins(stop.stay_duration_mins)}
                  </span>
                )}

                {spendLabel && (
                  <span className="rounded-full bg-[#C6D3C9] px-2.5 py-0.5 font-mono-tech text-[11px] font-bold text-[#141416]">
                    Spend: {spendLabel}
                  </span>
                )}

                {hasWarning && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FCD866] px-2.5 py-0.5 font-mono-tech text-[10px] font-bold text-[#141416]">
                    <AlertTriangle className="h-3 w-3" />
                    Check timing
                  </span>
                )}

                {!isClosed && (
                  <>
                    <button
                      type="button"
                      onClick={() => onEdit(stop)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#2C2C30] px-2.5 py-0.5 font-mono-tech text-[11px] font-medium text-white hover:bg-white/15"
                    >
                      <Edit3 className="h-3 w-3" />
                      Edit
                    </button>
                    {totalStops > 2 && (
                      <button
                        type="button"
                        onClick={() => onDelete(stop.id)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#2C2C30] px-2.5 py-0.5 font-mono-tech text-[11px] font-medium text-[#FA6754] hover:bg-white/15"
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

          <ActionCircleButton
            ariaLabel={`Places & Food guide for ${stop.name}`}
            onClick={() => onOpenGuide(stop)}
          />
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
  const [guideStop, setGuideStop] = useState<RouteStop | null>(null);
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

  const insertDialogRef = useRef<HTMLDivElement>(null);
  const editDialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(insertModalAfterIdx !== null, insertDialogRef, () => setInsertModalAfterIdx(null));
  useDialogA11y(Boolean(editingStop), editDialogRef, () => setEditingStop(null));

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } })
  );

  const centroid = useMemo(() => {
    const geo = stops.filter(
      (s) => s.lat != null && s.lng != null && Number.isFinite(s.lat) && Number.isFinite(s.lng)
    );
    if (geo.length === 0) return { lat: null, lng: null };
    const lat = geo.reduce((acc, s) => acc + (s.lat ?? 0), 0) / geo.length;
    const lng = geo.reduce((acc, s) => acc + (s.lng ?? 0), 0) / geo.length;
    return { lat, lng };
  }, [stops]);

  function openInsertModal(afterIdx: number) {
    const prev = afterIdx >= 0 ? stops[afterIdx] : null;
    const next = afterIdx + 1 < stops.length ? stops[afterIdx + 1] : null;
    const existingLeg =
      prev && next
        ? legs.find((l) => l.from_stop_id === prev.id && l.to_stop_id === next.id)
        : null;
    const inheritedMode = existingLeg?.travel_mode ?? 'car';
    setNewModePrev(inheritedMode);
    setNewModeNext(inheritedMode);
    setInsertModalAfterIdx(afterIdx);
  }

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
  const warnStopIds = new Set(
    scheduleWarnings.filter((w) => w.scope === 'stop').map((w) => w.targetId)
  );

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

  const { totalKm, totalTravelMins } = useMemo(() => {
    let km = 0;
    let mins = 0;
    for (let i = 0; i < stops.length - 1; i += 1) {
      const from = stops[i];
      const to = stops[i + 1];
      const leg = legs.find((l) => l.from_stop_id === from.id && l.to_stop_id === to.id);
      const mode = leg?.travel_mode ?? 'car';
      const est = estimateLegMetrics(from, to, mode);
      km += leg?.distance_km ?? est.distanceKm ?? 0;
      mins += leg?.duration_mins ?? est.durationMins ?? 0;
    }
    return { totalKm: km, totalTravelMins: mins };
  }, [stops, legs]);

  return (
    <div className="space-y-5">
      {/* TOP SPLIT: ICE CYAN MAP PANEL + SAGE TIMING SUMMARY */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="min-w-0 rounded-[24px] bg-[#BCEBF3] p-4 text-[#141416] sm:rounded-[28px] sm:p-5 lg:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-bold uppercase tracking-tight">
              ROUTE &amp; STOPS MAP
            </h2>
            {!isClosed && (
              <button
                type="button"
                onClick={() => openInsertModal(stops.length - 1)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#141416] px-4 py-2 font-mono-tech text-xs font-bold text-white transition hover:bg-[#2C2C30]"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Stop at End
              </button>
            )}
          </div>
          <RouteMap
            stops={stops}
            legs={legs}
            spendByStop={spendByStop}
            onSelectStop={(id) => {
              const s = stops.find((item) => item.id === id);
              if (s) setGuideStop(s);
            }}
          />
        </div>

        <div className="flex min-w-0 flex-col justify-between rounded-[24px] bg-[#C6D3C9] p-4 text-[#141416] sm:rounded-[28px] sm:p-5 lg:col-span-4">
          <div>
            <h2 className="font-display text-xl font-bold uppercase tracking-tight">
              ROUTE TIMING
            </h2>
            <p className="mt-1 font-mono-tech text-xs text-[#141416]/75">
              Includes boarding &amp; transit buffers per leg
            </p>
          </div>

          <div className="my-4 space-y-2.5">
            <NestedStatTile
              tone="sage"
              label="EST. DISTANCE"
              badge={`${stops.length} stops`}
              value={`${Math.round(totalKm)} km`}
            />
            <NestedStatTile
              tone="sage"
              label="TOTAL TRANSIT"
              badge={`${legs.length} legs`}
              value={formatDurationMins(totalTravelMins)}
            />
          </div>

          {scheduleWarnings.length > 0 ? (
            <div className="rounded-[20px] bg-[#FCD866] p-3 font-mono-tech text-[11px] text-[#141416]">
              <p className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-4 w-4" />
                Schedule Sanity ({scheduleWarnings.length})
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">
                {scheduleWarnings.map((w, idx) => (
                  <li key={`${w.targetId}-${idx}`}>{w.message}</li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="rounded-full bg-white px-3.5 py-2 text-center font-mono-tech text-[11px] font-bold text-[#141416]">
              All stop schedules look consistent
            </div>
          )}
        </div>
      </div>

      {/* LOWER TIMELINE LIST */}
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
                    hasWarning={warnStopIds.has(stop.id)}
                    onMoveUp={() => onReorderStops(idx, Math.max(0, idx - 1))}
                    onMoveDown={() => onReorderStops(idx, Math.min(stops.length - 1, idx + 1))}
                    onEdit={openEditModal}
                    onDelete={onDeleteStop}
                    onOpenGuide={setGuideStop}
                  />

                  {nextStop && (
                    <div className="grid grid-cols-12 items-center gap-2 sm:gap-4">
                      <div className="hidden sm:col-span-2 sm:block" />
                      <div className="col-span-12 ml-2 flex flex-wrap items-center justify-between gap-2 border-l-2 border-dashed border-white/15 py-2.5 pl-3 sm:col-span-10 sm:ml-4 sm:pl-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#7B7FF6] px-3 py-1 font-mono-tech text-[11px] font-semibold text-[#141416]">
                            <ModeIcon mode={currentMode} />
                            <select
                              aria-label={`Travel mode from ${stop.name} to ${nextStop.name}`}
                              disabled={isClosed}
                              value={currentMode}
                              onChange={(e) =>
                                onUpdateLegMode(leg, stop, nextStop, e.target.value as TravelMode)
                              }
                              className="cursor-pointer bg-transparent font-mono-tech text-[11px] font-semibold text-[#141416] outline-none"
                            >
                              {Object.entries(TRAVEL_MODE_CONFIG).map(([m, cfg]) => (
                                <option key={m} value={m} className="bg-[#222225] text-white">
                                  {cfg.label}
                                </option>
                              ))}
                            </select>
                          </span>

                          {dist != null && (
                            <span
                              title={
                                modeCfg.boardingBufferMins > 0
                                  ? `Includes +${modeCfg.boardingBufferMins}m ${modeCfg.label} boarding buffer`
                                  : undefined
                              }
                              className="font-mono-tech text-xs text-[#9B9BA3]"
                            >
                              {dist} km ({formatDurationMins(dur)})
                              {modeCfg.boardingBufferMins > 0 && (
                                <span className="ml-1 text-[10px] text-[#BCEBF3]">
                                  (+{modeCfg.boardingBufferMins}m buffer)
                                </span>
                              )}
                            </span>
                          )}
                        </div>

                        {!isClosed && (
                          <button
                            type="button"
                            onClick={() => openInsertModal(idx)}
                            className="inline-flex items-center gap-1 rounded-full bg-[#FA6754] px-3 py-1 font-mono-tech text-[11px] font-bold text-[#141416] transition hover:bg-[#FF8675]"
                          >
                            <Plus className="h-3 w-3 stroke-[2.5]" />
                            Insert stop here
                          </button>
                        )}
                      </div>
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
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Insert route stop"
        >
          <div
            ref={insertDialogRef}
            className="w-full max-w-md rounded-t-[28px] border border-white/10 bg-[#222225] p-6 text-white sm:rounded-[28px]"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold uppercase">
                {insertModalAfterIdx < stops.length - 1
                  ? `Insert Stop Between ${stops[insertModalAfterIdx]?.name} & ${
                      stops[insertModalAfterIdx + 1]?.name
                    }`
                  : 'Add New Destination Stop'}
              </h3>
              <button
                type="button"
                onClick={() => setInsertModalAfterIdx(null)}
                className="rounded-full bg-[#2C2C30] p-1.5 text-[#9B9BA3] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={submitInsertStop} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block font-mono-tech text-xs text-[#9B9BA3]">
                  Stop Name
                </label>
                <PlaceAutocomplete
                  required
                  value={newPlace.name}
                  onChange={setNewPlace}
                  biasLat={centroid.lat}
                  biasLng={centroid.lng}
                  placeholder="e.g., Ajmer"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-mono-tech text-xs text-[#9B9BA3]">
                    Arrival Travel Mode
                  </label>
                  <select
                    value={newModePrev}
                    onChange={(e) => setNewModePrev(e.target.value as TravelMode)}
                    className="w-full rounded-xl bg-[#2C2C30] px-3 py-2.5 font-mono-tech text-xs text-white outline-none"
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
                    <label className="mb-1 block font-mono-tech text-xs text-[#9B9BA3]">
                      Next Leg Mode
                    </label>
                    <select
                      value={newModeNext}
                      onChange={(e) => setNewModeNext(e.target.value as TravelMode)}
                      className="w-full rounded-xl bg-[#2C2C30] px-3 py-2.5 font-mono-tech text-xs text-white outline-none"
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
                <label className="mb-1 block font-mono-tech text-xs text-[#9B9BA3]">
                  Planned Stay (hours)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={newStayHours}
                  onChange={(e) => setNewStayHours(e.target.value)}
                  className="w-full rounded-xl bg-[#2C2C30] px-3 py-2 font-mono-tech text-sm text-white outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono-tech text-xs text-[#9B9BA3]">Notes</label>
                <textarea
                  rows={2}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Things to see, pickup spot..."
                  className="w-full rounded-xl bg-[#2C2C30] px-3 py-2 font-mono-tech text-xs text-white outline-none"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setInsertModalAfterIdx(null)}
                  className="flex-1 rounded-full bg-[#2C2C30] py-2.5 font-display text-xs font-bold uppercase text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStop}
                  className="flex-1 rounded-full bg-[#FA6754] py-2.5 font-display text-xs font-bold uppercase text-[#141416] disabled:opacity-60"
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
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 backdrop-blur-xs sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Edit stop ${editingStop.name}`}
        >
          <div
            ref={editDialogRef}
            className="w-full max-w-md rounded-t-[28px] border border-white/10 bg-[#222225] p-6 text-white sm:rounded-[28px]"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold uppercase">Edit Stop Details</h3>
              <button
                type="button"
                onClick={() => setEditingStop(null)}
                className="rounded-full bg-[#2C2C30] p-1.5 text-[#9B9BA3] hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={submitEditStop} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block font-mono-tech text-xs text-[#9B9BA3]">
                  Stop Name
                </label>
                <PlaceAutocomplete
                  required
                  value={editPlace.name}
                  onChange={setEditPlace}
                  biasLat={centroid.lat}
                  biasLng={centroid.lng}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-mono-tech text-xs text-[#9B9BA3]">
                    Arrival Date/Time
                  </label>
                  <input
                    type="datetime-local"
                    value={editArrival}
                    onChange={(e) => setEditArrival(e.target.value)}
                    className="w-full rounded-xl bg-[#2C2C30] px-2.5 py-2 font-mono-tech text-xs text-white outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-mono-tech text-xs text-[#9B9BA3]">
                    Departure Date/Time
                  </label>
                  <input
                    type="datetime-local"
                    value={editDeparture}
                    onChange={(e) => setEditDeparture(e.target.value)}
                    className="w-full rounded-xl bg-[#2C2C30] px-2.5 py-2 font-mono-tech text-xs text-white outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block font-mono-tech text-xs text-[#9B9BA3]">
                  Stay Duration (hours)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={editStayHours}
                  onChange={(e) => setEditStayHours(e.target.value)}
                  className="w-full rounded-xl bg-[#2C2C30] px-3 py-2 font-mono-tech text-sm text-white outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono-tech text-xs text-[#9B9BA3]">Notes</label>
                <textarea
                  rows={3}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full rounded-xl bg-[#2C2C30] px-3 py-2 font-mono-tech text-xs text-white outline-none"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingStop(null)}
                  className="flex-1 rounded-full bg-[#2C2C30] py-2.5 font-display text-xs font-bold uppercase text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingStop}
                  className="flex-1 rounded-full bg-[#FA6754] py-2.5 font-display text-xs font-bold uppercase text-[#141416] disabled:opacity-60"
                >
                  {savingStop ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <StopGuideDrawer
        cityName={guideStop?.name ?? null}
        lat={guideStop?.lat ?? null}
        lng={guideStop?.lng ?? null}
        tripId={tripId}
        onClose={() => setGuideStop(null)}
      />
    </div>
  );
}
