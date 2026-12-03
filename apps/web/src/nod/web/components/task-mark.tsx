import { SteveAvatar } from './brand';

export function TaskMark({
  status,
  size = 19,
}: {
  status: 'working' | 'needs_you' | 'done';
  size?: number;
}) {
  if (status === 'working') {
    return (
      <span className="task-mark" role="img" aria-label="Working">
        <SteveAvatar size={size} mode="thinking" />
      </span>
    );
  }
  return (
    <svg
      className="task-mark"
      data-status={status}
      viewBox="0 0 32 32"
      width={size}
      height={size}
      role="img"
      aria-label={status === 'needs_you' ? 'Needs you' : 'Done'}
    >
      {status === 'needs_you' ? (
        <>
          <circle className="task-mark-fill" cx="16" cy="16" r="14" />
          <text
            className="task-mark-ask"
            x="16"
            y="16"
            textAnchor="middle"
            dominantBaseline="central"
          >
            ?
          </text>
        </>
      ) : (
        <circle className="task-mark-ring" cx="16" cy="16" r="10" />
      )}
      {status === 'done' && <path className="task-mark-check" d="M11 16.5l3.5 3.5 6.5-7.5" />}
    </svg>
  );
}
