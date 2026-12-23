'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { buildMonthGrid, formatDayGameLabel, groupDayPlaysByGame, placementDateKey, toDateKey, type CalendarDay } from '@/lib/calendar-grid';
import type { CalendarParticipant, CalendarPlaySummary, Group, Proposal, ProposalWithGroup } from '@/lib/types';
import { InlineProposalPanel } from '@/components/inline-proposal-panel';
import { Button } from '@/components/ui/button';
import { proposalStatusClasses } from '@/components/proposal-status-badge';
import { cn } from '@/lib/cn';
import { CalendarPlayLauncher } from '@/components/calendar-play-launcher';
import { apiFetch } from '@/lib/api';
import { PlayLogDialog, type PlayLogDefaults } from '@/components/play-log-dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { SessionPlaceControl } from '@/components/session-place-control';
import { DisclosureChevron } from '@/components/ui/disclosure-chevron';
import { hhmm } from '@/lib/datetime';
import { formatDuration } from '@/lib/time-interval';

// Column labels for the Monday-first grid — one initial per weekday,
// left to right Mon..Sun.
const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const;
const playsCache = new Map<string, CalendarPlaySummary[]>();

type CalendarItem = Proposal | ProposalWithGroup;
type PendingCalendarPlay = { game: CalendarPlaySummary['game']; defaults: PlayLogDefaults; hiddenUntilCreated?: boolean };

function hasGroupName(item: CalendarItem): item is ProposalWithGroup {
  return 'groupName' in item;
}

function badgeLabel(item: CalendarItem): string {
  const labels: Record<CalendarItem['status'], string> = {
    collecting: 'Collecting RSVPs',
    confirming: 'Awaiting confirmation',
    confirmed: 'Confirmed session',
    cancelled: 'Cancelled',
  };
  const base = labels[item.status];
  return hasGroupName(item) ? `${base} — ${item.groupName}` : base;
}

function compactBadgeLabel(item: CalendarItem): string {
  const labels: Record<CalendarItem['status'], string> = {
    collecting: 'RSVP',
    confirming: 'Confirming',
    confirmed: 'Set',
    cancelled: 'Cancelled',
  };
  return labels[item.status];
}

function participantHue(id: string): number {
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return (hash >>> 0) % 360;
}

function ParticipantIcons({ participants, leftAligned = false }: { participants: CalendarParticipant[]; leftAligned?: boolean }) {
  const hues = new Map<string, number>();
  const usedHues = new Set<number>();
  for (const participant of [...participants].sort((left, right) => left.id.localeCompare(right.id))) {
    let hue = participantHue(participant.id);
    while (usedHues.has(hue)) hue = (hue + 137.508) % 360;
    usedHues.add(hue);
    hues.set(participant.id, hue);
  }
  return <span className={`${leftAligned ? '' : 'ml-auto'} flex shrink-0 -space-x-1`} aria-label={participants.map((participant) => participant.name).join(', ')}>
    {participants.map((participant) => <Avatar key={participant.id} title={participant.name} className="relative size-5 border border-surface-raised text-[0.55rem] text-white" style={{ backgroundColor: `hsl(${hues.get(participant.id)} 58% 42%)` }}><AvatarFallback>{participant.name.charAt(0).toUpperCase()}</AvatarFallback>{participant.isWinner && <svg aria-label="Winner" viewBox="0 0 16 16" className="absolute right-0 top-0 size-2.5 fill-amber-300 stroke-amber-950 stroke-[0.8]"><path d="M2 5.5 5 8l3-5 3 5 3-2.5-1 7H3l-1-7Z" /></svg>}</Avatar>)}
  </span>;
}

function Disclosure({ expanded, children }: { expanded: boolean; children: React.ReactNode }) {
  return <div className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`} aria-hidden={!expanded} inert={!expanded}><div className="overflow-hidden">{children}</div></div>;
}

interface WeekRowExpanderProps {
  isExpanded: boolean;
  date: string | null;
  dayProposals: CalendarItem[];
  dayPlays: CalendarPlaySummary[];
  draftOpen: boolean;
  onSetDraftOpen: (open: boolean) => void;
  groups: Group[];
  defaultGroupId?: string;
  onProposalsChanged?: () => void;
  onPlayLogged: () => void;
  expandedPlayId: string | null;
  onExpandedPlayChange: (id: string | null) => void;
  scrollTarget: { playId: string; seq: number } | null;
  newPlay: PendingCalendarPlay | null;
  onNewPlayChange: (play: PendingCalendarPlay | null) => void;
}

function WeekRowExpander({
  isExpanded,
  date,
  dayProposals,
  dayPlays,
  draftOpen,
  onSetDraftOpen,
  groups,
  defaultGroupId,
  onProposalsChanged,
  onPlayLogged,
  expandedPlayId,
  onExpandedPlayChange,
  scrollTarget,
  newPlay,
  onNewPlayChange,
}: WeekRowExpanderProps) {
  const [cachedDate, setCachedDate] = useState<string | null>(date);
  const [cachedProposals, setCachedProposals] = useState<CalendarItem[]>(dayProposals);
  const [cachedPlays, setCachedPlays] = useState<CalendarPlaySummary[]>(dayPlays);
  const [cachedDraftOpen, setCachedDraftOpen] = useState<boolean>(draftOpen);
  const contentRef = useRef<HTMLDivElement>(null);
  const playRowRefs = useRef(new Map<string, HTMLButtonElement>());
  const focusedPlayIdRef = useRef<string | null>(null);
  const scrolledSeqRef = useRef<number | null>(null);
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const [expandedProposals, setExpandedProposals] = useState<Record<string, boolean>>({});

  // Keep last state cached during collapse transition
  if (date && date !== cachedDate) {
    setCachedDate(date);
    setCachedProposals(dayProposals);
    setCachedPlays(dayPlays);
    setCachedDraftOpen(draftOpen);
  }

  const currentDate = isExpanded ? date : cachedDate;
  const currentProposals = isExpanded ? dayProposals : cachedProposals;
  const currentPlays = isExpanded ? dayPlays : cachedPlays;
  const currentDraftOpen = isExpanded ? draftOpen : cachedDraftOpen;
  const today = toDateKey(new Date());
  const canPropose = Boolean(currentDate && currentDate >= today);

  function playRow(play: CalendarPlaySummary) {
    const expanded = expandedPlayId === play.id;
    const artwork = play.game.thumbnail || play.game.image;
    return <div key={play.id} className="overflow-hidden rounded-sm border border-border bg-surface-raised">
      <button ref={(element) => { if (element) playRowRefs.current.set(play.id, element); else playRowRefs.current.delete(play.id); }} type="button" aria-expanded={expanded} onClick={() => onExpandedPlayChange(expanded ? null : play.id)} className="flex min-h-12 w-full items-center gap-3 px-3 py-2 text-left">
        {artwork ? (
          // BGG image hosts are external and vary at runtime.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={artwork} alt="" className="size-8 rounded-sm object-cover" />
        ) : <span className="flex size-8 items-center justify-center rounded-sm bg-accent-2 font-display text-accent-2-ink">{play.game.name.charAt(0)}</span>}
        <strong className="min-w-0 truncate">{expanded ? `${play.game.name} details` : play.game.name}</strong>
        {!defaultGroupId && <span className="hidden shrink-0 rounded-full border border-border px-2 py-0.5 text-xs font-semibold text-text-muted sm:inline">{play.groupName}</span>}
        <ParticipantIcons participants={play.playParticipants} leftAligned />
        {play.startedAt && play.endedAt && <span className="shrink-0 text-xs text-text-muted">{hhmm(play.startedAt)}–{hhmm(play.endedAt)}</span>}
        {play.durationMinutes && <span className="shrink-0 text-xs text-text-muted">{formatDuration(play.durationMinutes)}</span>}
        {play.status === 'abandoned' && <span className="shrink-0 text-xs font-semibold text-accent">Abandoned</span>}
        <span className="flex-1" />
        <DisclosureChevron expanded={expanded} />
      </button>
      <Disclosure expanded={expanded}><div className="border-t border-border"><PlayLogDialog inline embedded game={play.game} open={expanded} editPlayId={play.id} defaults={{ groupId: play.groupId, playedDate: play.playedDate, userIds: [] }} onOpenChange={(open) => { if (!open) onExpandedPlayChange(null); }} onLogged={onPlayLogged} /></div></Disclosure>
    </div>;
  }

  useEffect(() => {
    if (!isExpanded || !contentRef.current) return;

    const updateHeight = () => {
      if (contentRef.current) setContentHeight(contentRef.current.scrollHeight);
    };

    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [isExpanded, currentDate, currentDraftOpen]);

  useEffect(() => {
    if (!expandedPlayId) {
      focusedPlayIdRef.current = null;
      return;
    }
    const row = playRowRefs.current.get(expandedPlayId);
    if (row && focusedPlayIdRef.current !== expandedPlayId) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ behavior: 'smooth', block: 'start' });
      focusedPlayIdRef.current = expandedPlayId;
    }
  }, [expandedPlayId, currentPlays]);

  useEffect(() => {
    if (!scrollTarget || !isExpanded) {
      if (!scrollTarget) scrolledSeqRef.current = null;
      return;
    }
    const row = playRowRefs.current.get(scrollTarget.playId);
    if (row && scrolledSeqRef.current !== scrollTarget.seq) {
      row.focus({ preventScroll: true });
      row.scrollIntoView({ behavior: 'smooth', block: 'start' });
      scrolledSeqRef.current = scrollTarget.seq;
    }
  }, [scrollTarget, isExpanded, currentPlays]);

  return (
    <div
      className={cn(
        'overflow-hidden transition-[height,opacity] duration-300 ease-in-out',
        isExpanded ? 'opacity-100 my-2' : 'opacity-0 my-0'
      )}
      style={{
        height: isExpanded ? (contentHeight === null ? 'auto' : `${contentHeight}px`) : 0,
      }}
    >
      <div ref={contentRef}>
        {currentDate && <div className="flex flex-col gap-3">
          {currentProposals.map((proposal) => {
            const expanded = expandedProposals[proposal.id] ?? currentPlays.length === 0;
            const proposalPlays = currentPlays.filter((play) => play.proposalId === proposal.id);
            return <Fragment key={proposal.id}><div className="overflow-hidden rounded-sm border border-border bg-surface-raised">
              <div className="flex min-h-11 items-center gap-3 px-3 py-2">
                <button type="button" aria-expanded={expanded} onClick={() => setExpandedProposals((current) => ({ ...current, [proposal.id]: !expanded }))} className="flex min-w-0 shrink-0 items-center gap-3 text-left">
                  <span className="shrink-0 text-sm font-semibold">{expanded ? 'Session details' : proposal.session ? 'Session' : badgeLabel(proposal)}</span>
                  {!defaultGroupId && hasGroupName(proposal) && <span className="hidden text-xs font-semibold text-text-muted sm:inline">{proposal.groupName}</span>}
                  <ParticipantIcons participants={proposal.participants ?? []} leftAligned />
                </button>
                {proposal.session && <div className="w-56 max-w-[40%]"><SessionPlaceControl groupId={proposal.groupId} sessionId={proposal.session.id} place={proposal.session.place} canEdit={Boolean(proposal.canManage)} onChanged={() => { onProposalsChanged?.(); }} /></div>}
                <button type="button" aria-label={expanded ? 'Collapse session details' : 'Expand session details'} aria-expanded={expanded} onClick={() => setExpandedProposals((current) => ({ ...current, [proposal.id]: !expanded }))} className="ml-auto flex self-stretch flex-1 items-center justify-end p-2 text-text-muted"><DisclosureChevron expanded={expanded} /></button>
              </div>
              <Disclosure expanded={expanded}><div className="border-t border-border"><InlineProposalPanel embedded proposalId={proposal.id} groups={groups} defaultGroupId={defaultGroupId} onProposalsChanged={onProposalsChanged} onPlayLogged={onPlayLogged} onSelectPlayGame={(game, defaults) => onNewPlayChange({ game, defaults, hiddenUntilCreated: true })} /></div></Disclosure>
            </div>{proposalPlays.map(playRow)}</Fragment>;
          })}
          {[...new Map(currentPlays.filter((play) => !play.proposalId).map((play) => [play.sessionId, play])).values()].map((session) => <Fragment key={session.sessionId}>
            <div className="flex min-h-10 flex-wrap items-center gap-3 border-b border-border px-1 py-2">
              <span className="text-xs font-semibold text-text-muted">Logged session</span>
              {!defaultGroupId && <span className="hidden text-xs font-semibold text-text sm:inline">{session.groupName}</span>}
              <ParticipantIcons participants={session.sessionParticipants} leftAligned />
              <div className="w-56 max-w-full"><SessionPlaceControl groupId={session.groupId} sessionId={session.sessionId} place={session.sessionPlace} canEdit={session.canEdit} onChanged={onPlayLogged} /></div>
            </div>
            {currentPlays.filter((play) => !play.proposalId && play.sessionId === session.sessionId).map(playRow)}
          </Fragment>)}
          {currentPlays.filter((play) => play.proposalId && !currentProposals.some((proposal) => proposal.id === play.proposalId)).map(playRow)}
          {newPlay && <div hidden={newPlay.hiddenUntilCreated}><PlayLogDialog inline game={newPlay.game} open defaults={newPlay.defaults} onOpenChange={(open) => { if (!open) onNewPlayChange(null); }} onLogged={onPlayLogged} onCreated={(playId) => { onNewPlayChange(null); onExpandedPlayChange(playId); onPlayLogged(); }} /></div>}
          {canPropose && (currentProposals.length === 0 || currentDraftOpen) ? <InlineProposalPanel proposalId={null} draftDate={currentDate} groups={groups} defaultGroupId={defaultGroupId} onProposalsChanged={onProposalsChanged} onPlayLogged={onPlayLogged} onSelectProposal={() => onSetDraftOpen(false)} /> : canPropose ? <div className="flex justify-start"><Button type="button" variant="secondary" className="px-3 py-1 text-xs" onClick={() => onSetDraftOpen(true)}>+ Add proposal</Button></div> : null}
        </div>}
      </div>
    </div>
  );
}

export interface CalendarMonthGridProps {
  proposals: CalendarItem[];
  groups?: Group[];
  defaultGroupId?: string;
  onProposalsChanged?: () => void;
}

export function CalendarMonthGrid({
  proposals,
  groups = [],
  defaultGroupId,
  onProposalsChanged,
}: CalendarMonthGridProps) {
  const [monthAnchor, setMonthAnchor] = useState<Date>(() => new Date());
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const [draftOpen, setDraftOpen] = useState(false);
  const initialGroupIdsKey = (defaultGroupId ? [defaultGroupId] : groups.map((group) => group.id)).join(',');
  const [playState, setPlayState] = useState<{ key: string; rows: CalendarPlaySummary[] }>(() => ({ key: initialGroupIdsKey, rows: playsCache.get(initialGroupIdsKey) ?? [] }));
  const [playRefresh, setPlayRefresh] = useState(0);
  const [expandedPlayId, setExpandedPlayId] = useState<string | null>(null);
  const [scrollTarget, setScrollTarget] = useState<{ playId: string; seq: number } | null>(null);
  const [newPlay, setNewPlay] = useState<PendingCalendarPlay | null>(null);
  const groupIdsKey = (defaultGroupId ? [defaultGroupId] : groups.map((group) => group.id)).join(',');
  const plays = useMemo(() => playState.key === groupIdsKey ? playState.rows : playsCache.get(groupIdsKey) ?? [], [groupIdsKey, playState]);

  useEffect(() => {
    if (!groupIdsKey) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no groups means there are no visible plays.
      setPlayState({ key: '', rows: [] });
      return;
    }
    let cancelled = false;
    void Promise.all(groupIdsKey.split(',').map(async (groupId) => {
      const response = await apiFetch(`/groups/${groupId}/plays`, { cache: 'no-store' });
      if (!response.ok) throw new Error('Unable to load logged plays');
      return response.json() as Promise<CalendarPlaySummary[]>;
    })).then((rows) => {
      if (!cancelled) {
        const next = rows.flat();
        playsCache.set(groupIdsKey, next);
        setPlayState({ key: groupIdsKey, rows: next });
      }
    }).catch(() => {
      if (!cancelled) {
        playsCache.delete(groupIdsKey);
        setPlayState({ key: groupIdsKey, rows: [] });
      }
    });
    return () => { cancelled = true; };
  }, [groupIdsKey, playRefresh]);

  const grid = useMemo(() => buildMonthGrid(monthAnchor), [monthAnchor]);

  const weeks = useMemo(() => {
    const rows: CalendarDay[][] = [];
    for (let i = 0; i < grid.length; i += 7) {
      rows.push(grid.slice(i, i + 7));
    }
    return rows;
  }, [grid]);

  const byDate = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const proposal of proposals) {
      const key = placementDateKey(proposal);
      const existing = map.get(key) ?? [];
      existing.push(proposal);
      map.set(key, existing);
    }
    return map;
  }, [proposals]);

  const playsByDate = useMemo(() => {
    const map = new Map<string, CalendarPlaySummary[]>();
    for (const play of plays) map.set(play.playedDate, [...(map.get(play.playedDate) ?? []), play]);
    return map;
  }, [plays]);

  // Determine which week row (if any) contains the currently selected date
  const activeWeekIndex = useMemo(() => {
    if (!activeDate) return -1;
    return weeks.findIndex((week) =>
      week.some((day) => toDateKey(day.date) === activeDate)
    );
  }, [activeDate, weeks]);

  function handleSelectDate(key: string) {
    setScrollTarget(null);
    if (activeDate === key) {
      setActiveDate(null);
      setExpandedPlayId(null);
      setDraftOpen(false);
      setNewPlay(null);
    } else {
      setActiveDate(key);
      setExpandedPlayId(null);
      setDraftOpen(false);
      setNewPlay(null);
    }
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => {
           setActiveDate(null);
           setDraftOpen(false);
           setNewPlay(null);
           setMonthAnchor((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1));
          }}
          className="text-xs text-text-muted hover:text-text"
        >
          ← Prev
        </button>
        <span className="font-semibold text-sm">
          {monthAnchor.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
        </span>
        <button
          type="button"
          onClick={() => {
           setActiveDate(null);
           setDraftOpen(false);
           setNewPlay(null);
           setMonthAnchor((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1));
          }}
          className="text-xs text-text-muted hover:text-text"
        >
          Next →
        </button>
        <button
          type="button"
          onClick={() => {
           setActiveDate(null);
           setDraftOpen(false);
           setNewPlay(null);
           setMonthAnchor(new Date());
          }}
          className="text-xs text-text-muted hover:text-text underline"
        >
          Today
        </button>
      </div>

      <div className="mb-1 grid grid-cols-7 gap-1">
        {WEEKDAY_INITIALS.map((initial, index) => (
          <div key={`${initial}-${index}`} className={cn('text-center text-xs font-medium', index >= 5 ? 'text-accent' : 'text-text-muted')}>
            {initial}
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-1">
        {weeks.map((week, weekIndex) => {
           const isRowExpanded = activeWeekIndex === weekIndex;
           const dayProposalsForActiveDate = activeDate ? (byDate.get(activeDate) ?? []) : [];
           const dayPlaysForActiveDate = activeDate ? (playsByDate.get(activeDate) ?? []) : [];
           const hasExpandedContent = Boolean(activeDate && (
             dayProposalsForActiveDate.length > 0
             || dayPlaysForActiveDate.length > 0
             || newPlay
             || activeDate >= toDateKey(new Date())
           ));

          return (
            <div key={`week-${weekIndex}`} className="flex flex-col">
              <div className="grid grid-cols-7 gap-x-1">
                {week.map(({ date, inMonth }) => {
                  const key = toDateKey(date);
                  const dayProposals = byDate.get(key) ?? [];
                  const dayPlays = playsByDate.get(key) ?? [];
                  const directSessions = [...new Map(dayPlays
                    .filter((play) => !play.proposalId)
                    .map((play) => [play.sessionId, play])).values()];
                  const dayGameGroups = groupDayPlaysByGame(dayPlays);
                  const daySessions = [
                    ...dayProposals.map((item) => ({ id: `proposal:${item.id}`, label: compactBadgeLabel(item), groupName: !defaultGroupId && hasGroupName(item) ? item.groupName : null, title: badgeLabel(item), className: proposalStatusClasses(item.status), participants: item.participants ?? [] })),
                    ...directSessions.map((session) => ({ id: `session:${session.sessionId}`, label: 'Logged', groupName: defaultGroupId ? null : session.groupName, title: `Logged session${defaultGroupId ? '' : ` - ${session.groupName}`}`, className: 'bg-surface text-text-muted', participants: session.sessionParticipants })),
                  ];
                  const isSelected = activeDate === key;
                  const isToday = key === toDateKey(new Date());
                  const dateLabel = date.toLocaleDateString(undefined, { dateStyle: 'long' });
                  const itemCountLabel = dayPlays.length === 0
                    ? `${dayProposals.length} ${dayProposals.length === 1 ? 'proposal' : 'proposals'}`
                    : `${dayProposals.length} ${dayProposals.length === 1 ? 'proposal' : 'proposals'}, ${dayPlays.length} logged ${dayPlays.length === 1 ? 'play' : 'plays'}`;

                  return (
                    <div
                      key={key}
                      className={cn(
                        '@container/day relative flex min-h-20 w-full flex-col justify-start rounded border p-1 text-left text-xs transition-colors',
                        isSelected ? 'border-primary ring-1 ring-primary' : isToday ? 'border-accent ring-1 ring-accent' : 'border-border',
                        inMonth ? 'bg-surface-raised hover:bg-surface' : 'bg-surface text-text-muted hover:bg-surface-raised/50',
                        isToday && 'bg-highlight/20 hover:bg-highlight/30'
                      )}
                    >
                      <button type="button" className="absolute inset-0 rounded" onClick={() => handleSelectDate(key)} aria-label={daySessions.length > 0 || dayGameGroups.length > 0 ? `${dateLabel}, ${itemCountLabel}` : dateLabel} aria-pressed={isSelected} aria-expanded={isSelected} aria-current={isToday ? 'date' : undefined} />
                      <div className="pointer-events-none relative z-[1] flex h-full flex-1 flex-col">
                      <span className="flex items-center justify-between font-medium">
                        <span className={cn(inMonth && (date.getDay() === 6 || date.getDay() === 0) && 'text-accent')}>{date.getDate()}</span>
                      </span>
                      {daySessions.map((item) => <span key={item.id} title={`${item.title}${item.participants.length ? `: ${item.participants.map((participant) => participant.name).join(', ')}` : ''}`} className={cn('mt-1 flex w-full min-w-0 items-center gap-1 rounded px-1 font-medium', item.className)}><span className="shrink-0">{item.label}<span className="hidden sm:inline">{item.groupName ? ` · ${item.groupName}` : ''}</span></span>{item.participants.length > 0 && <span className="ml-auto hidden @min-[8rem]/day:block"><ParticipantIcons participants={item.participants.slice(0, 3)} /></span>}</span>)}
                       {dayGameGroups.length > 0 && <span className="mt-1 flex flex-wrap gap-1">
                        {dayGameGroups.map((group) => {
                          const label = formatDayGameLabel(group, defaultGroupId);
                          const artwork = group.game.thumbnail || group.game.image;
                          const thumbnail = artwork
                            ? (
                              // BGG image hosts are external and vary at runtime.
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={artwork} alt="" className="size-8 rounded-sm object-cover" />
                            )
                            : <span className="flex size-8 items-center justify-center rounded-sm bg-accent-2 font-display text-sm text-accent-2-ink">{group.game.name.charAt(0).toUpperCase()}</span>;
                           return (
                             <button
                               key={`game:${group.game.id}`}
                               type="button"
                               aria-label={label}
                               title={label}
                               className="pointer-events-auto relative shrink-0 rounded-sm hover:ring-2 hover:ring-accent-2"
                               onClick={() => {
                                 setActiveDate(key);
                                 if (group.count === 1) {
                                   setExpandedPlayId(group.firstPlayId);
                                   setScrollTarget(null);
                                 } else {
                                   setExpandedPlayId(null);
                                   setScrollTarget((current) => ({ playId: group.firstPlayId, seq: (current?.seq ?? 0) + 1 }));
                                 }
                               }}
                             >
                               {thumbnail}
                               {group.count > 1 && (
                                 <span
                                   aria-hidden="true"
                                   className="pointer-events-none absolute -bottom-0.5 -right-0.5 rounded-sm bg-text px-1 py-px text-[10px] leading-none font-semibold tabular-nums text-surface-raised ring-1 ring-surface-raised"
                                 >
                                   ×{group.count}
                                 </span>
                               )}
                             </button>
                           );
                        })}
                       </span>}
                       {key <= toDateKey(new Date()) && <div className={`pointer-events-auto mt-auto overflow-hidden transition-[max-height,opacity,padding] duration-200 ease-out ${isSelected ? 'max-h-12 pt-1 opacity-100' : 'pointer-events-none max-h-0 pt-0 opacity-0'}`} aria-hidden={!isSelected} inert={!isSelected}><CalendarPlayLauncher compact date={key} groups={groups} defaultGroupId={defaultGroupId} onLogged={() => setPlayRefresh((current) => current + 1)} onSelectGame={(game, groupId) => setNewPlay({ game, defaults: { groupId: defaultGroupId ? groupId : '', playedDate: key, userIds: [] } })} /></div>}
                       </div>
                    </div>
                  );
                })}
              </div>

              {/* Inline Expander with Stacked Date Proposals */}
              <WeekRowExpander
                isExpanded={isRowExpanded && hasExpandedContent}
                date={isRowExpanded && hasExpandedContent ? activeDate : null}
                dayProposals={dayProposalsForActiveDate}
                dayPlays={dayPlaysForActiveDate}
                draftOpen={draftOpen}
                onSetDraftOpen={setDraftOpen}
                groups={groups}
                defaultGroupId={defaultGroupId}
                onProposalsChanged={onProposalsChanged}
                onPlayLogged={() => setPlayRefresh((current) => current + 1)}
                expandedPlayId={expandedPlayId}
                onExpandedPlayChange={setExpandedPlayId}
                scrollTarget={isRowExpanded ? scrollTarget : null}
                newPlay={isRowExpanded ? newPlay : null}
                onNewPlayChange={setNewPlay}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
