/* Modified for DSH Workbench to integrate the DeepSeek Harness host. */
import { useState } from 'react';

const ideas = [
  { title: 'Remind me to plan my week', when: 'Fridays' },
  { title: 'Recap what we worked on this week', when: 'Fridays' },
  { title: 'Send me a short news brief on my industry', when: 'Weekdays' },
  { title: 'Watch a product’s price and tell me when it drops', when: 'Every day' },
  { title: 'Remind me to send my invoices', when: 'Every month' },
  { title: 'Check my competitors’ websites for news', when: 'Every week' },
];

function shuffled<T>(items: T[]) {
  const list = [...items];
  for (let index = list.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [list[index], list[other]] = [list[other]!, list[index]!];
  }
  return list;
}

export function ScheduleIdeas({ first, onAsk }: { first: boolean; onAsk(text: string): void }) {
  const [shown] = useState(() => shuffled(ideas).slice(0, 3));
  return (
    <section className="schedule-ideas" aria-labelledby="schedule-ideas-title">
      <h2 id="schedule-ideas-title">
        {first ? 'Or start from an idea' : 'Ideas for another schedule'}
      </h2>
      <div className="task-cards">
        {shown.map((idea) => {
          return (
            <button
              key={idea.title}
              type="button"
              className="task-card"
              onClick={() =>
                onAsk(
                  `Help me schedule this: ${idea.title}, ${idea.when.toLowerCase()}. Ask me one question at a time for anything you need.`,
                )
              }
            >
              <span className="task-title">{idea.title}</span>
              <span className="task-meta">
                <span>{idea.when}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
