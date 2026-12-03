/* Modified for DSH Workbench to integrate the DeepSeek Harness host. */
// Adapted from n8n-io/nod. Harness records delivery receipts independently of model completion.
import { Fragment, useId, useRef, useState } from 'react';
import { ChevronDown, LoaderCircle, MessageSquare, Play, Sparkles } from '../components/icons';
import type { Activity, Schedule } from '../../shared/contracts';
import { usePageData } from '../hooks/use-page-data';
import { api, errorMessage } from '../lib/api';
import { pageDataCache } from '../lib/page-data-cache';
import { scheduleDate, scheduleLabel } from '../lib/schedules';
import { useDateFormat } from '../lib/date-format';
import { DeletePlan } from '../components/delete-plan';
import { PauseSwitch, ScheduleEditor, useDirectChange } from '../components/plan-controls';
import { Button, Loading, Notice } from '../components/ui';

interface Delivery {
  id: string;
  sessionId: string;
  workspaceId: string | null;
  deliveredAt: string;
  scheduledFor: string;
}

interface History {
  deliveries: Delivery[];
  nextCursor: string | null;
}

function Deliveries({ id, timeZone, onOpenTask }: {
  id: string;
  timeZone: string;
  onOpenTask: (id: string) => void;
}) {
  const format = useDateFormat();
  const path = `/api/schedule-runs?scheduleId=${encodeURIComponent(id)}&limit=10`;
  const latest = usePageData<History>(path);
  const [earlier, setEarlier] = useState<History | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rows = new Map([...(latest.data?.deliveries ?? []), ...(earlier?.deliveries ?? [])].map(row => [row.id, row]));
  const cursor = earlier ? earlier.nextCursor : latest.data?.nextCursor;
  async function loadEarlier() {
    if (!cursor || busy) return;
    setBusy(true);
    setError('');
    try {
      const page = await api<History>(`${path}&cursor=${encodeURIComponent(cursor)}`);
      setEarlier({ deliveries: [...rows.values(), ...page.deliveries], nextCursor: page.nextCursor });
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <section className="schedule-runs" aria-label="Delivery history">
    <h3>Delivery history</h3>
    {(latest.error || error) && <Notice>{latest.error || error}</Notice>}
    {!latest.data && latest.loading && <Loading label="Loading deliveries…" />}
    {latest.data && !rows.size && <p className="muted">No deliveries yet.</p>}
    {rows.size > 0 && <ul className="schedule-run-list">
      {[...rows.values()].map(row => <li key={row.id}>
        <button type="button" className="schedule-run-row" onClick={() => row.workspaceId ? window.location.assign('/?' + new URLSearchParams({ workspace: row.workspaceId, threadId: row.sessionId }).toString()) : onOpenTask(row.sessionId)}>
          <MessageSquare size={15} aria-hidden="true" />
          <span>Delivered {scheduleDate(row.deliveredAt, timeZone, format)}</span>
        </button>
      </li>)}
    </ul>}
    {cursor && <Button size="sm" variant="ghost" onClick={() => void loadEarlier()} disabled={busy}>Earlier deliveries</Button>}
  </section>;
}

type HarnessSchedule = Schedule & { ended?: boolean; executing?: boolean; timingLabel?: string | null };

export function ScheduleRow({ schedule, onAsk, onOpenTask, defaultOpen = false }: {
  schedule: HarnessSchedule; activity?: Activity[]; onAsk(text: string): void; onOpenTask(id: string): void; defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [starting, setStarting] = useState(false);
  const [runError, setRunError] = useState('');
  const request = useRef(false);
  const detailsId = useId();
  const dateFormat = useDateFormat();
  const change = useDirectChange(schedule.id);
  const date = (value: string) => scheduleDate(value, schedule.timeZone, dateFormat);
  const rule = schedule.kind === 'once'
    ? date(schedule.runAt!)
    : schedule.timingLabel || scheduleLabel(schedule.cron ?? '', dateFormat);
  const timing = [
    schedule.ended ? 'Ended' : !schedule.enabled ? 'Paused' : schedule.kind === 'once' ? 'One time' : null,
    rule, schedule.kind === 'recurring' && schedule.enabled && schedule.nextRun ? `next ${date(schedule.nextRun)}` : null,
    schedule.timeZone !== dateFormat.timeZone ? schedule.timeZone : null,
  ].filter(Boolean);
  async function runNow() {
    if (request.current) return;
    request.current = true;
    setStarting(true);
    setRunError('');
    try {
      await api('/api/schedule/run?id=' + encodeURIComponent(schedule.id), {
        method: 'POST', body: JSON.stringify({ expectedRevision: schedule.revision }),
      });
      setOpen(true);
    } catch (cause) { setRunError(errorMessage(cause)); }
    finally {
      await pageDataCache.refresh('/api/schedules', true);
      pageDataCache.revalidateActive('/api/schedule-runs');
      request.current = false;
      setStarting(false);
    }
  }
  return <article className="schedule-row" data-open={open || undefined} data-paused={!schedule.enabled || undefined}>
    <div className="schedule-row-main" onClick={event => {
      if (!(event.target as HTMLElement).closest('button,a,input,label')) setOpen(!open);
    }}>
      <div className="schedule-row-switch">{!schedule.ended && <PauseSwitch schedule={schedule} change={change} />}</div>
      <div className="schedule-row-name">
        <h2><button className="schedule-row-title" aria-expanded={open} aria-controls={detailsId} onClick={() => setOpen(!open)}>{schedule.title}</button></h2>
        <p className="schedule-row-when"><span>{timing.map((part, index) => <Fragment key={index}>{index > 0 && '\u00a0· '}<span className="schedule-row-part">{part}</span></Fragment>)}</span></p>
      </div>
      <Button variant="ghost" size="icon" className="schedule-row-run" disabled={starting || schedule.executing || change.busy || change.uncertain}
        aria-label={`Run now: ${schedule.title}`} title={schedule.executing ? 'Delivery in progress' : 'Run now'} onClick={() => void runNow()}>
        {starting || schedule.executing ? <LoaderCircle size={16} className="spin" /> : <Play size={16} />}
      </Button>
      <ChevronDown size={16} className="schedule-row-chevron" aria-hidden="true" />
    </div>
    {runError && <Notice>{runError}</Notice>}
    <div id={detailsId} className="saved-plan-details schedule-row-details" data-open={open} aria-hidden={!open} inert={!open}>
      <div className="saved-plan-details-content"><div className="schedule-row-more">
        <p className="saved-plan-description">{schedule.prompt}</p>
        <div className="schedule-row-actions">
          {!schedule.timingLabel && <ScheduleEditor schedule={schedule} change={change} />}
          <Button variant="ghost" size="sm" onClick={() => onAsk(`Help me adjust schedule ${schedule.id}, named ${JSON.stringify(schedule.title)}. Ask what I want to change.`)}>
            <Sparkles size={16} aria-hidden="true" />Ask Steve
          </Button>
          <DeletePlan id={schedule.id} title={schedule.title} revision={schedule.revision} />
        </div>
        {open && <Deliveries id={schedule.id} timeZone={schedule.timeZone} onOpenTask={onOpenTask} />}
      </div></div>
    </div>
  </article>;
}
