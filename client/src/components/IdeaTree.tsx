// The whole talk as a tree: cards from the board and chat messages, each under the idea it answers.
import { textIn } from '../../../shared/languages';
import type { Lang, TreeIdea } from '../../../shared/types';
import type { T } from '../i18n';
import { session } from '../net/session';
import { useSession } from '../net/useSession';
import { AuthorFlag } from './Flag';
import { ChatIcon, CloseIcon } from './icons';
import { personStyle, Planet } from './Planet';

const LABEL = { same: 'same_idea', builds: 'builds_on', disagrees: 'conflict' } as const;

export function IdeaTree({ t, lang }: { t: T; lang: Lang }) {
  const { room } = useSession();
  const ideas = room?.summary.data?.ideas ?? [];
  if (!room || ideas.length === 0) return <p className="muted">{t('tree_empty')}</p>;
  const cards = new Map(room.cards.map((c, i) => [c.id, i + 1]));
  const entries = new Map([...room.cards, ...room.messages].map((e) => [e.id, e]));

  const node = (idea: TreeIdea) => {
    const entry = entries.get(idea.id);
    if (!entry) return null;
    const number = cards.get(idea.id);
    const text = textIn(idea, lang);
    return (
      <li key={idea.id} data-testid="idea">
        <div className="idea" style={personStyle(entry.color)}>
          <header>
            <Planet color={entry.color} size={18} />
            <strong className="person">{entry.authorName}</strong>
            <AuthorFlag by={entry} size={18} />
            {idea.parentId && (
              <span className={`idea-relation ${idea.relation}`}>
                {t(LABEL[idea.relation])}
                <button type="button" aria-label={t('remove_link')} title={t('remove_link')} onClick={() => session.send({ type: 'unlink_idea', id: idea.id })}><CloseIcon size={14} /></button>
              </span>
            )}
            <span className="card-number">{number ?? <ChatIcon size={15} />}</span>
          </header>
          {number
            ? <button type="button" className="idea-text" title={t('show_card', { n: number })} onClick={() => window.dispatchEvent(new CustomEvent('starboard:focus', { detail: idea.id }))}>{text}</button>
            : <p className="idea-text">{text}</p>}
        </div>
        {branch(idea.id)}
      </li>
    );
  };
  const branch = (parentId: string | null) => {
    const children = ideas.filter((i) => i.parentId === parentId);
    return children.length > 0 && <ul>{children.map(node)}</ul>;
  };
  return <div className="idea-tree" data-testid="tree">{branch(null)}</div>;
}
