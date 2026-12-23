import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const apiFetch = jest.fn<typeof fetch>();
const scrollIntoView = jest.fn();

jest.unstable_mockModule('@/lib/api', () => ({ apiFetch }));

jest.unstable_mockModule('@/components/inline-proposal-panel', () => ({
  InlineProposalPanel: ({ proposalId, draftDate, onSelectPlayGame }: { proposalId: string | null; draftDate?: string; onSelectPlayGame?: (game: never, defaults: never) => void }) => proposalId ? <div>Existing proposal{onSelectPlayGame && <button type="button" onClick={() => onSelectPlayGame({ id: 42, name: 'Azul' } as never, { groupId: 'group-proposal', playedDate: '2026-05-01', proposalId, userIds: ['user-1'] } as never)}>Log proposed game</button>}</div> : <div>Proposal draft {draftDate}</div>,
}));

jest.unstable_mockModule('@/components/calendar-play-launcher', () => ({
  CalendarPlayLauncher: ({ date, onSelectGame }: { date: string; onSelectGame?: (game: never, groupId: string) => void }) => <button type="button" onClick={() => onSelectGame?.({ id: 42, name: 'Azul' } as never, 'group-1')}>Log play {date}</button>,
}));

jest.unstable_mockModule('@/components/play-log-dialog', () => ({
  PlayLogDialog: ({ editPlayId, inline, defaults, onCreated }: { editPlayId?: string; inline?: boolean; defaults?: { groupId: string }; onCreated?: (playId: string) => void }) => <div data-group-id={defaults?.groupId}><span>{inline ? 'Inline' : 'Modal'} logged play {editPlayId}</span>{onCreated && <button type="button" onClick={() => onCreated('play-new')}>Complete play creation</button>}</div>,
}));

jest.unstable_mockModule('@/components/session-place-control', () => ({
  SessionPlaceControl: () => <div>Session place</div>,
}));

const { CalendarMonthGrid } = await import('./calendar-month-grid');

class ResizeObserverMock {
  constructor(callback: ResizeObserverCallback) {
    void callback;
  }

  observe(target: Element, options?: ResizeObserverOptions) {
    void target;
    void options;
  }

  unobserve(target: Element) {
    void target;
  }

  disconnect() {}
}

describe('CalendarMonthGrid', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 4, 1));
    global.ResizeObserver = ResizeObserverMock as typeof ResizeObserver;
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    apiFetch.mockReset();
    scrollIntoView.mockReset();
  });

  afterEach(() => {
    cleanup();
    jest.useRealTimers();
  });

  it('exposes a proposed day as a named button with selected and expanded state', () => {
    render(
      <CalendarMonthGrid
        proposals={[{
          id: 'proposal-1',
          groupId: 'group-1',
          createdBy: 'user-1',
          proposedDate: '2026-05-15',
          hostId: null,
          status: 'collecting',
          confirmedStart: null,
          confirmedEnd: null,
          createdAt: '2026-04-01T00:00:00.000Z',
        }]}
      />
    );

    const day = screen.getByRole('button', { name: 'May 15, 2026, 1 proposal' });
    expect(day.parentElement?.className).toContain('justify-start');
    expect(day.getAttribute('aria-pressed')).toBe('false');
    expect(day.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(day);

    expect(day.getAttribute('aria-pressed')).toBe('true');
    expect(day.getAttribute('aria-expanded')).toBe('true');
  });

  it.each([
    ['collecting', 'RSVP'],
    ['confirming', 'Confirming'],
    ['confirmed', 'Set'],
  ] as const)('labels a %s proposal with its lifecycle stage', (status, label) => {
    render(
      <CalendarMonthGrid proposals={[{
        id: `proposal-${status}`,
        groupId: 'group-1',
        createdBy: 'user-1',
        proposedDate: '2026-05-15',
        hostId: null,
        status,
        confirmedStart: null,
        confirmedEnd: null,
        createdAt: '2026-04-01T00:00:00.000Z',
      }]} />,
    );

    expect(screen.getByText(label)).toBeTruthy();
  });

  it('distinguishes Saturday and Sunday headings and date numbers', () => {
    render(<CalendarMonthGrid proposals={[]} />);

    const weekendHeadings = screen.getAllByText('S');
    expect(weekendHeadings[0].className).toContain('text-accent');
    expect(weekendHeadings[1].className).toContain('text-accent');
    expect(within(screen.getByRole('button', { name: 'May 2, 2026' }).parentElement!).getByText('2').className).toContain('text-accent');
    expect(within(screen.getByRole('button', { name: 'May 3, 2026' }).parentElement!).getByText('3').className).toContain('text-accent');
  });

  it('offers only play logging before today', () => {
    render(<CalendarMonthGrid proposals={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'April 30, 2026' }));
    expect(screen.getByRole('button', { name: 'Log play 2026-04-30' })).toBeTruthy();
    expect(screen.queryByText('Proposal draft 2026-04-30')).toBeNull();
  });

  it('offers proposal creation and play logging today', () => {
    render(<CalendarMonthGrid proposals={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'May 1, 2026' }));
    expect(screen.getByText('Proposal draft 2026-05-01')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Log play 2026-05-01' })).toBeTruthy();
  });

  it('expands the play action inside the selected date cell', () => {
    render(<CalendarMonthGrid proposals={[]} />);
    const day = screen.getByRole('button', { name: 'May 1, 2026' });
    fireEvent.click(day);
    const launcher = screen.getByRole('button', { name: 'Log play 2026-05-01' });
    expect(day.parentElement?.contains(launcher)).toBe(true);
    expect(launcher.parentElement?.className).toContain('opacity-100');

    fireEvent.click(day);
    expect(launcher.parentElement?.className).toContain('opacity-0');
  });

  it('does not add week-panel spacing for an empty past date', () => {
    render(<CalendarMonthGrid proposals={[]} />);
    const day = screen.getByRole('button', { name: 'April 30, 2026' });
    fireEvent.click(day);

    const week = day.parentElement?.parentElement?.parentElement;
    expect(week?.children[1]?.className).toContain('my-0');
  });

  it('uses the same spacing between week rows and date columns', () => {
    const { container } = render(<CalendarMonthGrid proposals={[]} />);
    const week = container.querySelector('.grid-cols-7.gap-x-1');
    expect(week?.parentElement?.parentElement?.className).toContain('gap-1');
  });

  it('marks and highlights today', () => {
    render(<CalendarMonthGrid proposals={[]} />);
    const today = screen.getByRole('button', { name: 'May 1, 2026' });
    expect(today.getAttribute('aria-current')).toBe('date');
    expect(today.parentElement?.className).toContain('bg-highlight/20');
  });

  it('mounts a new play editor only in the currently expanded week', () => {
    jest.setSystemTime(new Date(2026, 4, 31));
    render(<CalendarMonthGrid proposals={[]} groups={[{ id: 'group-1', name: 'Thursday Games', ownerId: 'user-1', isSolo: false, createdAt: '' }]} />);
    fireEvent.click(screen.getByRole('button', { name: 'May 1, 2026' }));
    fireEvent.click(screen.getByRole('button', { name: 'May 8, 2026' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log play 2026-05-08' }));
    const editor = screen.getAllByText('Inline logged play');
    expect(editor.length).toBe(1);
    expect(editor[0].closest('[data-group-id]')?.getAttribute('data-group-id')).toBe('');
  });

  it('offers only proposal creation after today', () => {
    render(<CalendarMonthGrid proposals={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'May 2, 2026' }));
    expect(screen.getByText('Proposal draft 2026-05-02')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Log play 2026-05-02' })).toBeNull();
  });

  it('shows logged plays returned for the calendar group', async () => {
    apiFetch.mockResolvedValue({
      ok: true,
      json: async () => [{
        id: 'play-1',
        sessionId: 'session-1',
        proposalId: null,
        groupId: 'group-1',
        groupName: 'Thursday Games',
        game: { id: 1, bggId: 230802, name: 'Azul', image: null, thumbnail: null, minPlayers: 2, maxPlayers: 4, playingTime: 45, yearPublished: 2017, rating: 7.7 },
        playedDate: '2026-05-01',
        status: 'finished',
        durationMinutes: 45,
        notes: null,
        canEdit: true,
        sessionParticipants: [{ id: 'user:user-1', name: 'Alice' }, { id: 'guest:guest-1', name: 'Bob' }],
        playParticipants: [{ id: 'user:user-1', name: 'Alice', isWinner: true }, { id: 'guest:guest-1', name: 'Bob', isWinner: false }],
        sessionPlace: null,
      }],
    } as Response);

    render(<CalendarMonthGrid proposals={[]} groups={[{ id: 'group-1', name: 'Thursday Games', ownerId: 'user-1', isSolo: false, createdAt: '' }]} />);

    expect(await screen.findByRole('button', { name: 'Played Azul - Thursday Games' })).toBeTruthy();
    expect(screen.getByText('Logged')).toBeTruthy();
    expect(screen.getByTitle('Logged session - Thursday Games: Alice, Bob')).toBeTruthy();
    expect(screen.getByLabelText('Alice, Bob').parentElement?.className).toContain('hidden');
    expect(screen.getByTitle('Alice').getAttribute('style')).not.toBe(screen.getByTitle('Bob').getAttribute('style'));
    expect(apiFetch).toHaveBeenCalledWith('/groups/group-1/plays', { cache: 'no-store' });

    fireEvent.click(screen.getByRole('button', { name: 'Played Azul - Thursday Games' }));
    const playRow = screen.getByText('Azul details').closest('button')!;
    expect(within(within(playRow).getByTitle('Alice')).getByLabelText('Winner')).toBeTruthy();
    expect(within(within(playRow).getByTitle('Bob')).queryByLabelText('Winner')).toBeNull();
    expect(screen.getByText('Inline logged play play-1')).toBeTruthy();
  });

  it('allows a member to expand a play logged by somebody else', async () => {
    apiFetch.mockResolvedValue({
      ok: true,
      json: async () => [{
        id: 'play-member', sessionId: 'session-member', proposalId: null, groupId: 'group-member', groupName: 'Thursday Games',
        game: { id: 1, bggId: 230802, name: 'Azul', image: null, thumbnail: null, minPlayers: 2, maxPlayers: 4, playingTime: 45, yearPublished: 2017, rating: 7.7 },
        playedDate: '2026-05-01', status: 'finished', durationMinutes: null, notes: null, canEdit: false,
        sessionParticipants: [], playParticipants: [], sessionPlace: null,
      }],
    } as Response);
    render(<CalendarMonthGrid proposals={[]} groups={[{ id: 'group-member', name: 'Thursday Games', ownerId: 'owner-1', isSolo: false, createdAt: '' }]} />);

    fireEvent.click(await screen.findByRole('button', { name: 'Played Azul - Thursday Games' }));

    expect(screen.getByText('Inline logged play play-member')).toBeTruthy();
  });

  it('shows only each play participants when plays share a session', async () => {
    const basePlay = {
      sessionId: 'session-1',
      proposalId: null,
      groupId: 'group-1',
      groupName: 'Thursday Games',
      playedDate: '2026-05-01',
      status: 'finished' as const,
      durationMinutes: null,
      notes: null,
      canEdit: true,
      sessionParticipants: [
        { id: 'user:user-1', name: 'Alice' },
        { id: 'guest:guest-1', name: 'Bob' },
        { id: 'guest:guest-2', name: 'Carol' },
      ],
      sessionPlace: null,
    };
    apiFetch.mockResolvedValue({
      ok: true,
      json: async () => [
        { ...basePlay, id: 'play-1', game: { id: 1, name: 'Azul', image: null, thumbnail: null }, playParticipants: basePlay.sessionParticipants.slice(0, 2) },
        { ...basePlay, id: 'play-2', game: { id: 2, name: 'Cascadia', image: null, thumbnail: null }, playParticipants: [basePlay.sessionParticipants[0], basePlay.sessionParticipants[2]] },
      ],
    } as Response);

    render(<CalendarMonthGrid proposals={[]} groups={[{ id: 'group-1', name: 'Thursday Games', ownerId: 'user-1', isSolo: false, createdAt: '' }]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'May 1, 2026, 0 proposals, 2 logged plays' }));

    const azulRow = screen.getByText('Azul').closest('button')!;
    const cascadiaRow = screen.getByText('Cascadia').closest('button')!;
    expect(within(azulRow).getByLabelText('Alice, Bob')).toBeTruthy();
    expect(within(azulRow).queryByTitle('Carol')).toBeNull();
    expect(within(cascadiaRow).getByLabelText('Alice, Carol')).toBeTruthy();
    expect(within(cascadiaRow).queryByTitle('Bob')).toBeNull();
  });

  it('uses session rows as separators for plays from different groups', async () => {
    const play = (id: string, sessionId: string, groupId: string, groupName: string, gameName: string) => ({
      id,
      sessionId,
      proposalId: null,
      groupId,
      groupName,
      game: { id: id === 'play-1' ? 1 : 2, name: gameName, image: null, thumbnail: null },
      playedDate: '2026-05-01',
      status: 'finished' as const,
      durationMinutes: null,
      notes: null,
      canEdit: true,
      sessionParticipants: [{ id: `user:${groupId}`, name: groupName }],
      playParticipants: [],
      sessionPlace: null,
    });
    apiFetch.mockImplementation(async (input) => ({
      ok: true,
      json: async () => String(input).includes('/group-1/')
        ? [play('play-1', 'session-1', 'group-1', 'Thursday Games', 'Azul')]
        : [play('play-2', 'session-2', 'group-2', 'Weekend Crew', 'Cascadia')],
    } as Response));

    render(<CalendarMonthGrid proposals={[]} groups={[
      { id: 'group-1', name: 'Thursday Games', ownerId: 'user-1', isSolo: false, createdAt: '' },
      { id: 'group-2', name: 'Weekend Crew', ownerId: 'user-1', isSolo: false, createdAt: '' },
    ]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'May 1, 2026, 0 proposals, 2 logged plays' }));

    const separators = screen.getAllByText('Logged session').map((label) => label.parentElement!);
    const azulRow = screen.getByText('Azul').closest('button')!;
    const cascadiaRow = screen.getByText('Cascadia').closest('button')!;
    expect(separators[0].compareDocumentPosition(azulRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(azulRow.compareDocumentPosition(separators[1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(separators[1].compareDocumentPosition(cascadiaRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(azulRow).getByText('Thursday Games').className).toContain('hidden');
    expect(within(cascadiaRow).getByText('Weekend Crew').className).toContain('sm:inline');
    expect(screen.getByTitle('Logged session - Thursday Games: Thursday Games').textContent).toContain('Logged · Thursday Games');
  });

  it('resolves avatar colour collisions within a participant list', async () => {
    apiFetch.mockResolvedValue({
      ok: true,
      json: async () => [{
        id: 'play-collision',
        sessionId: 'session-collision',
        proposalId: null,
        groupId: 'group-1',
        groupName: 'Thursday Games',
        game: { id: 1, name: 'Azul', image: null, thumbnail: null },
        playedDate: '2026-05-01',
        status: 'finished',
        durationMinutes: null,
        notes: null,
        canEdit: true,
        sessionParticipants: [],
        playParticipants: [{ id: 'user:Aa', name: 'Alex' }, { id: 'user:BB', name: 'Amy' }],
        sessionPlace: null,
      }],
    } as Response);

    render(<CalendarMonthGrid proposals={[]} groups={[{ id: 'group-1', name: 'Thursday Games', ownerId: 'user-1', isSolo: false, createdAt: '' }]} />);
    fireEvent.click(await screen.findByRole('button', { name: 'May 1, 2026, 0 proposals, 1 logged play' }));

    const row = screen.getByText('Azul').closest('button')!;
    expect(within(row).getByTitle('Alex').textContent).toBe('A');
    expect(within(row).getByTitle('Amy').textContent).toBe('A');
    expect(within(row).getByTitle('Alex').getAttribute('style')).not.toBe(within(row).getByTitle('Amy').getAttribute('style'));
  });

  it.each([
    ['a selected group', 'group-panel-selected', 'group-panel-selected'],
    ['Personal mode', undefined, 'group-panel-personal'],
  ])('replaces the temporary editor with one expanded details panel in %s', async (_label, defaultGroupId, groupId) => {
    const play = {
      id: 'play-new', sessionId: 'session-1', proposalId: null, groupId, groupName: 'Thursday Games',
      game: { id: 42, name: 'Azul', image: null, thumbnail: null }, playedDate: '2026-05-01', status: 'finished' as const,
      durationMinutes: null, notes: null, canEdit: true, sessionParticipants: [], playParticipants: [], sessionPlace: null,
    };
    apiFetch
      .mockResolvedValueOnce({ ok: true, json: async () => [] } as Response)
      .mockResolvedValue({ ok: true, json: async () => [play] } as Response);
    render(<CalendarMonthGrid proposals={[]} groups={[{ id: groupId, name: 'Thursday Games', ownerId: 'user-1', isSolo: false, createdAt: '' }]} defaultGroupId={defaultGroupId} />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'May 1, 2026' }));
    fireEvent.click(screen.getByRole('button', { name: 'Log play 2026-05-01' }));

    fireEvent.click(screen.getByRole('button', { name: 'Complete play creation' }));

    expect(await screen.findByText('Azul details')).toBeTruthy();
    expect(screen.getByText('Inline logged play play-new')).toBeTruthy();
    expect(screen.queryByText('Inline logged play')).toBeNull();
    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
  });

  it('moves a proposal play into an expanded logged-play panel and focuses it', async () => {
    const existingPlay = {
      id: 'play-existing', sessionId: 'session-proposal', proposalId: 'proposal-1', groupId: 'group-proposal', groupName: 'Game Night',
      game: { id: 7, name: 'Catan', image: null, thumbnail: null }, playedDate: '2026-05-01', status: 'finished' as const,
      durationMinutes: null, notes: null, canEdit: true, sessionParticipants: [], playParticipants: [], sessionPlace: null,
    };
    const play = {
      id: 'play-new', sessionId: 'session-proposal', proposalId: 'proposal-1', groupId: 'group-proposal', groupName: 'Game Night',
      game: { id: 42, name: 'Azul', image: null, thumbnail: null }, playedDate: '2026-05-01', status: 'finished' as const,
      durationMinutes: null, notes: null, canEdit: true, sessionParticipants: [], playParticipants: [], sessionPlace: null,
    };
    apiFetch
      .mockResolvedValueOnce({ ok: true, json: async () => [existingPlay] } as Response)
      .mockResolvedValue({ ok: true, json: async () => [existingPlay, play] } as Response);
    render(<CalendarMonthGrid proposals={[{
      id: 'proposal-1', groupId: 'group-proposal', createdBy: 'user-1', proposedDate: '2026-05-01', hostId: null,
      status: 'confirmed', confirmedStart: null, confirmedEnd: null, createdAt: '2026-04-01T00:00:00.000Z',
    }]} groups={[{ id: 'group-proposal', name: 'Game Night', ownerId: 'user-1', isSolo: false, createdAt: '' }]} defaultGroupId="group-proposal" />);
    await screen.findByRole('button', { name: 'Played Catan' });
    fireEvent.click(screen.getByRole('button', { name: 'May 1, 2026, 1 proposal, 1 logged play' }));
    fireEvent.click(screen.getByRole('button', { name: 'Expand session details' }));

    const proposalPanel = screen.getByText('Existing proposal').parentElement!;
    fireEvent.click(screen.getByRole('button', { name: 'Log proposed game' }));
    const temporaryEditor = screen.getByText('Inline logged play');
    expect(proposalPanel.contains(temporaryEditor)).toBe(false);
    expect(temporaryEditor.closest('[hidden]')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Complete play creation', hidden: true }));

    await waitFor(() => expect(apiFetch).toHaveBeenCalledTimes(2));
    const playRow = (await screen.findByText('Azul details')).closest('button')!;
    expect(screen.getByText('Inline logged play play-new')).toBeTruthy();
    expect(playRow.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(playRow);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    expect(proposalPanel.contains(screen.getByText('Inline logged play play-new'))).toBe(false);
  });

  it('collapses repeated plays of the same game into one badge, counts abandoned plays, and orders chronologically', async () => {
    const makePlay = (overrides: Record<string, unknown>) => ({
      sessionId: 'session-1',
      proposalId: null,
      groupId: 'group-1',
      groupName: 'Friday Night',
      playedDate: '2026-05-01',
      status: 'finished',
      durationMinutes: null,
      startedAt: null,
      endedAt: null,
      createdAt: '2026-05-01T18:00:00.000Z',
      notes: null,
      canEdit: true,
      sessionParticipants: [],
      playParticipants: [],
      sessionPlace: null,
      ...overrides,
    });
    apiFetch.mockImplementation(async (input) => ({
      ok: true,
      json: async () => String(input).includes('/group-1/')
        ? [
          makePlay({ id: 'play-scout-2', game: { id: 10, name: 'Scout', image: null, thumbnail: null }, status: 'abandoned', startedAt: '2026-05-01T21:00:00.000Z', createdAt: '2026-05-01T21:05:00.000Z' }),
          makePlay({ id: 'play-azul-1', game: { id: 20, name: 'Azul', image: null, thumbnail: null }, startedAt: null, createdAt: '2026-05-01T20:00:00.000Z' }),
          makePlay({ id: 'play-scout-1', game: { id: 10, name: 'Scout', image: null, thumbnail: null }, startedAt: '2026-05-01T19:00:00.000Z', createdAt: '2026-05-01T21:00:00.000Z' }),
        ]
        : [
          makePlay({ id: 'play-scout-3', sessionId: 'session-2', groupId: 'group-2', groupName: 'Solo', game: { id: 10, name: 'Scout', image: null, thumbnail: null }, startedAt: '2026-05-01T22:00:00.000Z', createdAt: '2026-05-01T22:10:00.000Z' }),
        ],
    } as Response));

    render(<CalendarMonthGrid proposals={[]} groups={[
      { id: 'group-1', name: 'Friday Night', ownerId: 'user-1', isSolo: false, createdAt: '' },
      { id: 'group-2', name: 'Solo', ownerId: 'user-1', isSolo: true, createdAt: '' },
    ]} />);

    const scoutButton = await screen.findByRole('button', { name: 'Played Scout (3 plays) - Friday Night, Solo' });
    const azulButton = screen.getByRole('button', { name: 'Played Azul - Friday Night' });

    expect(scoutButton.getAttribute('title')).toBe('Played Scout (3 plays) - Friday Night, Solo');
    expect(within(scoutButton).getByText('×3')).toBeTruthy();
    expect(within(azulButton).queryByText(/^×/)).toBeNull();
    // Scout's earliest play (19:00) is before Azul's createdAt (20:00)
    expect(scoutButton.compareDocumentPosition(azulButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Clicking a grouped icon opens the day without auto-expanding a play edit dialog, and focuses the first play of that game
    fireEvent.click(scoutButton);
    const scoutRows = screen.getAllByText('Scout').map((el) => el.closest('button')!);
    expect(scoutRows).toHaveLength(3);
    expect(scoutRows.every((row) => row.getAttribute('aria-expanded') === 'false')).toBe(true);
    expect(screen.queryByText(/details$/)).toBeNull();
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
    // First play of Scout chronologically is play-scout-1 (which is the second Scout row in group-1's arrival order)
    expect(document.activeElement).toBe(scoutRows[1]);

    // Clicking the grouped icon again while the day is open keeps the day expanded and scrolls again
    scrollIntoView.mockClear();
    fireEvent.click(scoutButton);
    expect(screen.getAllByText('Scout')).toHaveLength(3);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it('omits group names from grouped icon labels on a group-scoped calendar', async () => {
    apiFetch.mockResolvedValue({
      ok: true,
      json: async () => [
        {
          id: 'play-1', sessionId: 'session-1', proposalId: null, groupId: 'group-scoped', groupName: 'Friday Night',
          game: { id: 10, name: 'Scout', image: null, thumbnail: null }, playedDate: '2026-05-01', status: 'finished',
          durationMinutes: null, startedAt: '2026-05-01T19:00:00.000Z', endedAt: null, createdAt: '2026-05-01T19:30:00.000Z',
          notes: null, canEdit: true, sessionParticipants: [], playParticipants: [], sessionPlace: null,
        },
        {
          id: 'play-2', sessionId: 'session-1', proposalId: null, groupId: 'group-scoped', groupName: 'Friday Night',
          game: { id: 10, name: 'Scout', image: null, thumbnail: null }, playedDate: '2026-05-01', status: 'finished',
          durationMinutes: null, startedAt: '2026-05-01T19:45:00.000Z', endedAt: null, createdAt: '2026-05-01T20:00:00.000Z',
          notes: null, canEdit: true, sessionParticipants: [], playParticipants: [], sessionPlace: null,
        },
      ],
    } as Response);

    render(<CalendarMonthGrid proposals={[]} groups={[{ id: 'group-scoped', name: 'Friday Night', ownerId: 'user-1', isSolo: false, createdAt: '' }]} defaultGroupId="group-scoped" />);

    const scoutButton = await screen.findByRole('button', { name: 'Played Scout (2 plays)' });
    expect(scoutButton.getAttribute('title')).toBe('Played Scout (2 plays)');
    expect(within(scoutButton).getByText('×2')).toBeTruthy();
  });
});
