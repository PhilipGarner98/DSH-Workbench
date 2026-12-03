/* Modified for DSH Workbench to integrate the DeepSeek Harness host. */
import { randomUUID } from '@deepseek-ai/dsh-util-crypto'
import { useEffect, useId, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import {
  CalendarClock,
  ChevronDown,
  Circle,
  CircleAlert,
  CircleCheck,
  CircleSlash,
  Clock,
  Hourglass,
  LoaderCircle,
  LockKeyhole,
  MessageCircle,
  MessageSquare,
} from '../components/icons';
import type {
  Activity,
  Schedule,
  Task,
  TaskDetail,
  WorkspaceCommand,
} from '../../shared/contracts';
import { taskHeadline, taskLabels } from '../../shared/task-status';
import { InlineName } from '../components/inline-name';
import { WorkspaceCommandLine } from '../components/workspace-command';
import { pageDataCache } from '../lib/page-data-cache';
import { api } from '../lib/api';
import { PageTitle } from '../components/page-title';
import { NewPlan, PlanToast, ScheduleTask } from '../components/plan-controls';
import { Button, Dialog, DialogContent, DialogTitle, Field, Input, Loading, Notice } from '../components/ui';
import { MessageText } from '../components/message';
import { usePageData } from '../hooks/use-page-data';
import { captureAnalytics } from '../lib/analytics';
import { formatDateTime, useDateFormat } from '../lib/date-format';
import { post, errorMessage } from '../lib/api';
import { ScheduleRow } from './schedule';
import { ScheduleIdeas } from '../components/schedule-ideas';
import { LiveLine } from '../components/live-line';
import { WorkModel } from '../components/model-choices';

const icons = {
  queued: Clock,
  failed: CircleAlert,
  working: LoaderCircle,
  needs_you: MessageCircle,
  waiting: Hourglass,
  scheduled: CalendarClock,
  done: CircleCheck,
  cancelled: CircleSlash,
};
const closed = (task: Task) => task.status === 'done' || task.status === 'cancelled';

function TaskActivity({ id }: { id: string }) {
  const data = usePageData<TaskDetail>(`/api/task?id=${encodeURIComponent(id)}`);
  if (data.error) return <Notice>Could not load activity. {data.error}</Notice>;
  const rows: Array<TaskDetail['events'][number] & { count: number }> = [];
  for (const event of data.data?.events ?? []) {
    const last = rows.at(-1);
    if (
      last &&
      event.type !== 'message' &&
      event.type !== 'step' &&
      last.type === event.type &&
      last.summary === event.summary &&
      last.site === event.site &&
      last.parentRunId === event.parentRunId
    )
      last.count++;
    else rows.push({ ...event, count: 1 });
  }
  return (
    <ol className="task-activity" role="list">
      {rows.map((event) => (
        <li
          key={event.id}
          data-kind={event.type === 'message' || event.type === 'step' ? event.type : 'tool'}
          data-helper={Boolean(event.parentRunId)}
        >
          {event.type === 'message' || event.type === 'step' ? (
            <Markdown allowedElements={[]} unwrapDisallowed>
              {event.summary}
            </Markdown>
          ) : (
            <span>
              {event.type === 'tool_failed' && (
                <CircleAlert size={14} aria-label="Failed" className="task-activity-failed" />
              )}
              {event.parentRunId ? 'Helper · ' : ''}
              {event.summary}
              {event.site ? ` · ${event.site}` : ''}
              {event.count > 1 ? ` ×${event.count}` : ''}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function TaskCommands({ id }: { id: string }) {
  const data = usePageData<{ commands: WorkspaceCommand[] }>(`/api/task/commands?id=${encodeURIComponent(id)}`);
  const commands = data.data?.commands ?? [];
  const [selected, setSelected] = useState<WorkspaceCommand | null>(null);
  return (
    <section className="task-commands" aria-label="Workspace commands">
      <p className="task-commands-where">
        <LockKeyhole size={14} aria-hidden="true" />
        Commands and tool results from this Harness session.
      </p>
      {data.error ? (
        <Notice>{data.error}</Notice>
      ) : !data.data ? (
        <Loading label="Loading commands…" />
      ) : !commands.length ? (
        <p className="task-preview-meta">No commands yet.</p>
      ) : (
        <ol role="list">
          {commands.map((command) => (
            <li
              key={command.id}
              className={
                command.state === 'failed' || (command.exitCode !== null && command.exitCode !== 0)
                  ? 'is-failed'
                  : undefined
              }
            >
              {command.helper && <small>Helper</small>}
              <WorkspaceCommandLine command={command} onOpen={() => setSelected(command)} />
            </li>
          ))}
        </ol>
      )}
      {selected && <Dialog open onOpenChange={open => !open && setSelected(null)}>
        <DialogContent className="workspace-command-dialog" aria-describedby={undefined}>
          <DialogTitle>Tool call</DialogTitle><pre className="workspace-command-text">{selected.command}</pre>
          <h3 className="workspace-command-output-title">Saved output</h3>
          <pre className="workspace-command-output">{selected.output || 'No output recorded.'}</pre>
        </DialogContent>
      </Dialog>}
    </section>
  );
}

export function TaskCard({ task, live, onOpenTask }: { task: Task; live?: Activity; onOpenTask(id: string): void }) {
  const headingId = useId();
  const [expanded, setExpanded] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [showCommands, setShowCommands] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState('');
  const format = useDateFormat();
  const Icon = icons[task.status];
  const when = (value: string) => formatDateTime(value, format, { weekday: true });
  const steps = task.steps ?? [];
  const completed =
    task.status === 'done' ? steps.length : Math.min(task.stepIndex ?? 0, steps.length);
  const state = (index: number) =>
    task.status === 'done' || index < completed
      ? 'done'
      : !closed(task) && index === (task.stepIndex ?? 0)
        ? 'current'
        : 'todo';
  const chevron = <ChevronDown size={16} aria-hidden="true" className="task-preview-chevron" />;
  const line =
    expanded && task.status === 'needs_you'
      ? task.now || 'Waiting for your answer'
      : taskHeadline(task);
  const showLive = live && (task.status === 'working' || task.status === 'queued') ? live : null;
  return (
    <article className="task-preview" data-status={task.status} aria-labelledby={headingId}>
      <h2 className="task-preview-heading">
        <button
          type="button"
          className={`task-preview-head${showLive ? ' task-preview-head-live' : ''}`}
          aria-expanded={expanded}
          aria-controls={`${headingId}-body`}
          onClick={() => {
            if (!expanded) captureAnalytics('task_action', { action: 'expand' });
            setExpanded(!expanded);
          }}
        >
          <span className="task-preview-top">
            <span className="task-preview-title" id={headingId}>
              {task.title}
            </span>
            <span className="task-status" data-status={task.status}>
              <Icon
                size={16}
                aria-hidden="true"
                className={task.status === 'working' ? 'spin' : undefined}
              />
              {taskLabels[task.status]}
            </span>
            {chevron}
          </span>
          {!showLive && (
            <span className="task-preview-line">
              <Markdown allowedElements={[]} unwrapDisallowed>
                {line}
              </Markdown>
            </span>
          )}
        </button>
      </h2>
      {showLive && (
        <div className="task-preview-live-line">
          <LiveLine item={showLive} />
        </div>
      )}
      <div
        className="task-preview-disclosure"
        id={`${headingId}-body`}
        data-open={expanded}
        aria-hidden={!expanded}
        inert={!expanded}
      >
        <div className="task-preview-clip">
          <div className="task-preview-body">
            <InlineName
              value={task.title}
              label="task title"
              save={async (title) => {
                await api(`/api/task/rename?id=${encodeURIComponent(task.id)}`, {
                  method: 'POST',
                  body: JSON.stringify({ title }),
                });
                await pageDataCache.refresh('/api/tasks', true);
              }}
            />
            {task.status === 'needs_you' && task.question && (
              <div className="task-preview-question">
                <MessageText text={task.question} />
              </div>
            )}
            {closed(task) && task.result && (
              <div className="task-preview-result">
                <MessageText text={task.result} />
              </div>
            )}
            {steps.length > 0 && (
              <ol className="task-preview-steps">
                {steps.map((step, index) => {
                  const progress = state(index);
                  const StepIcon =
                    progress === 'done' ? CircleCheck : progress === 'current' ? Icon : Circle;
                  return (
                    <li
                      key={index}
                      data-state={progress}
                      aria-current={progress === 'current' ? 'step' : undefined}
                    >
                      <StepIcon
                        size={16}
                        aria-hidden="true"
                        className={
                          progress === 'current' && task.status === 'working' ? 'spin' : undefined
                        }
                      />
                      <span>{step}</span>
                    </li>
                  );
                })}
              </ol>
            )}
            <p className="task-preview-meta">
              <Clock size={16} aria-hidden="true" />
              <span>
                {task.closedAt
                  ? `${task.status === 'cancelled' ? 'Stopped' : 'Finished'} ${formatDateTime(task.closedAt, format)}`
                  : `Started ${formatDateTime(task.createdAt, format)}`}
              </span>
            </p>
            {!closed(task) && (task.waitingFor.length > 0 || task.nextCheck || task.doneWhen) && (
              <ul className="task-facts">
                {task.waitingFor.map((wait) => (
                  <li key={`${wait.who}:${wait.via}`}>
                    <span>Waiting on</span>
                    {wait.who} · {wait.via}
                  </li>
                ))}
                {task.nextCheck && (
                  <li>
                    <span>Next check</span>
                    {when(task.nextCheck)}
                  </li>
                )}
                {task.doneWhen && (
                  <li>
                    <span>Done when</span>
                    {task.doneWhen}
                  </li>
                )}
              </ul>
            )}
            {!closed(task) && task.work && <WorkModel task={task} />}
            {(task.revision ?? 0) > (task.appliedRevision ?? 0) && !closed(task) && (
              <p className="task-preview-meta">Owner update queued</p>
            )}
            <div className="task-preview-actions">
              <Button variant="ghost" size="sm" onClick={() => onOpenTask(task.id)}>
                <MessageSquare size={16} aria-hidden="true" /> Open chat
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={showActivity}
                onClick={() => {
                  if (!showActivity) captureAnalytics('task_action', { action: 'show_activity' });
                  setShowActivity(!showActivity);
                }}
              >
                {showActivity ? 'Hide activity' : 'Show activity'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={showCommands}
                onClick={() => {
                  if (!showCommands) captureAnalytics('task_action', { action: 'show_commands' });
                  setShowCommands(!showCommands);
                }}
              >
                {showCommands ? 'Hide commands' : 'Show commands'}
              </Button>
              {!closed(task) && (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={stopping}
                  onClick={async () => {
                    captureAnalytics('task_action', { action: 'stop' });
                    setStopping(true);
                    setError('');
                    try {
                      await post(`/api/task/stop?id=${encodeURIComponent(task.id)}`);
                      await pageDataCache.refresh('/api/tasks', true);
                    } catch (cause) {
                      setError(errorMessage(cause));
                    } finally {
                      setStopping(false);
                    }
                  }}
                >
                  {stopping ? 'Stopping…' : 'Stop this task'}
                </Button>
              )}
            </div>
            {error && <Notice>{error}</Notice>}
            {showActivity && <TaskActivity id={task.id} />}
            {showCommands && <TaskCommands id={task.id} />}
            {task.status === 'done' && <ScheduleTask taskId={task.id} taskTitle={task.title} />}
          </div>
        </div>
      </div>
    </article>
  );
}

function LoadError({
  what,
  error,
  refreshing,
  retry,
}: {
  what: string;
  error: string;
  refreshing: boolean;
  retry(): Promise<unknown>;
}) {
  return (
    <Notice>
      Could not load {what}. {error}{' '}
      <Button variant="ghost" size="sm" disabled={refreshing} onClick={() => void retry()}>
        {refreshing ? 'Retrying…' : 'Try again'}
      </Button>
    </Notice>
  );
}

function Pending({ label }: { label: string }) {
  return (
    <div role="status">
      <Loading label={label} />
    </div>
  );
}

function NewTask({ onOpenTask }: { onOpenTask(id: string): void }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<string | null>(null);
  return <>
    <Button size="sm" variant="outline" onClick={() => setOpen(true)}>New task</Button>
    <Dialog open={open} onOpenChange={value => !busy && setOpen(value)}>
      <DialogContent className="schedule-editor-dialog" aria-describedby={undefined}>
        <DialogTitle>New task</DialogTitle>
        <form className="schedule-editor-form" onSubmit={async event => {
          event.preventDefault();
          if (!title.trim() || !prompt.trim() || busy) return;
          request.current ??= randomUUID();
          setBusy(true);
          setError('');
          try {
            const result = await api<{ task: { id: string } }>('/api/tasks', {
              method: 'POST', body: JSON.stringify({ title: title.trim(), prompt: prompt.trim(), clientMessageId: request.current }),
            });
            request.current = null;
            void pageDataCache.refresh('/api/tasks', true);
            setOpen(false);
            setTitle(''); setPrompt('');
            onOpenTask(result.task.id);
          } catch (cause) { setError(errorMessage(cause)); }
          finally { setBusy(false); }
        }}>
          <Field label="Name"><Input autoFocus required value={title} disabled={busy} onChange={event => { request.current = null; setTitle(event.target.value); }} /></Field>
          <Field label="Instructions"><textarea required className="input" rows={4} value={prompt} disabled={busy} onChange={event => { request.current = null; setPrompt(event.target.value); }} /></Field>
          {error && <Notice>{error}</Notice>}
          <div className="schedule-timing-actions">
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !title.trim() || !prompt.trim()}>{busy ? 'Starting…' : 'Start task'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}

export function Scheduled({
  onOpenTask,
  onAsk,
  activity = [],
}: {
  onAsk(text: string): void;
  onOpenTask(id: string): void;
  activity?: Activity[];
}) {
  const schedules = usePageData<Schedule[]>('/api/schedules');
  const tasks = usePageData<Task[]>('/api/tasks');
  const open = (tasks.data ?? []).filter((task) => !closed(task));
  const finished = (tasks.data ?? []).filter(closed);
  const upcoming = (schedules.data ?? [])
    .filter((schedule) => schedule.enabled && schedule.nextRun)
    .sort((a, b) => a.nextRun!.localeCompare(b.nextRun!) || a.id.localeCompare(b.id));
  const inactive = (schedules.data ?? []).filter((schedule) => !upcoming.includes(schedule));
  const inactiveGroup = useRef<HTMLDetailsElement>(null);
  const showInactiveByDefault = upcoming.length === 0;
  const hasActiveInactiveSchedule = inactive.some(
    (schedule) => schedule.activeRun || activity.some((item) => item.scheduleId === schedule.id),
  );
  useEffect(() => {
    if (hasActiveInactiveSchedule && inactiveGroup.current) inactiveGroup.current.open = true;
  }, [hasActiveInactiveSchedule, showInactiveByDefault]);
  const empty = Boolean(schedules.data && !schedules.data.length);
  return (
    <div className="content-page secondary-page tasks-page">
      <PlanToast />
      <header className="page-heading secondary-heading">
        <PageTitle path="/tasks" />
        <div className="secondary-heading-actions">
          <NewTask onOpenTask={onOpenTask} />
          {!empty && <NewPlan onAsk={onAsk} />}
        </div>
      </header>
      <p className="schedule-computer-note">
        Schedules run while the connected Harness host is awake.
      </p>
      {schedules.error && (
        <LoadError
          what="schedules"
          error={schedules.error}
          refreshing={schedules.refreshing}
          retry={schedules.refresh}
        />
      )}
      {tasks.error && (
        <LoadError
          what="tasks"
          error={tasks.error}
          refreshing={tasks.refreshing}
          retry={tasks.refresh}
        />
      )}
      {open.length > 0 && (
        <div className="saved-plan-list open-task-list">
          {open.map((task) => (
            <TaskCard
              onOpenTask={onOpenTask}
              key={task.id}
              task={task}
              live={activity.find((item) => item.taskId === task.id)}
            />
          ))}
        </div>
      )}
      {finished.length > 0 && (
        <details className="schedule-inactive" open={open.length === 0}>
          <summary>
            Finished <span>{finished.length}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </summary>
          <div className="saved-plan-list">
            {finished.map((task) => (
              <TaskCard onOpenTask={onOpenTask} key={task.id} task={task} />
            ))}
          </div>
        </details>
      )}
      {!schedules.data ? (
        schedules.loading && <Pending label="Loading schedules…" />
      ) : (
        <>
          {upcoming.length ? (
            <div className="schedule-list">
              {upcoming.map((schedule) => (
                <ScheduleRow
                  key={schedule.id}
                  schedule={schedule}
                  onOpenTask={onOpenTask}
                  activity={activity}
                  onAsk={onAsk}
                  defaultOpen={upcoming.length === 1}
                />
              ))}
            </div>
          ) : empty ? (
            <section className="schedule-empty" aria-labelledby="schedule-empty-title">
              <span className="schedule-empty-icon" aria-hidden="true">
                <CalendarClock size={18} />
              </span>
              <div className="schedule-empty-text">
                <h2 id="schedule-empty-title">Create your first schedule</h2>
                <p>
                  Set up a reminder, a regular summary or a check-in. Steve will help you work out
                  what to do and when.
                </p>
              </div>
              <NewPlan onAsk={onAsk} />
            </section>
          ) : (
            <p className="muted">No upcoming schedules.</p>
          )}
          {inactive.length > 0 && (
            <details className="schedule-inactive" ref={inactiveGroup} open={showInactiveByDefault}>
              <summary>
                Inactive <span>{inactive.length}</span>
                <ChevronDown size={16} aria-hidden="true" />
              </summary>
              <div className="schedule-list">
                {inactive.map((schedule) => (
                  <ScheduleRow
                    key={schedule.id}
                    schedule={schedule}
                    onOpenTask={onOpenTask}
                    activity={activity}
                    onAsk={onAsk}
                    defaultOpen={!upcoming.length && inactive.length === 1}
                  />
                ))}
              </div>
            </details>
          )}
          <ScheduleIdeas first={empty} onAsk={onAsk} />
        </>
      )}
    </div>
  );
}
