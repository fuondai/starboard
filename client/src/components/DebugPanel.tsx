import { useEffect, useState } from 'react';
import type { Lang } from '../../../shared/types';
import { translator } from '../i18n';
import { session } from '../net/session';
import { summarise, type Mark } from '../net/timings';
import { useSession } from '../net/useSession';

const ROWS: [string, Mark, Mark, boolean, number][] = [
  ['press > live text', 'press', 'interim', true, 1000],
  ['release > final text', 'release', 'final', true, 1500],
  ['release > card (mine)', 'release', 'card', true, 1500],
  ['release > card (others)', 'release', 'card', false, 1500],
  ['release > translation', 'release', 'translation', false, 3000],
  ['release > translation (mine)', 'release', 'translation', true, 3000],
  ['release > link', 'release', 'link', false, 5000],
  ['release > link (mine)', 'release', 'link', true, 5000],
];

export function DebugPanel({ lang }: { lang: Lang }) {
  useSession();
  const [bytes, setBytes] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => void session.receivedBytes().then(setBytes), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <details className="debug" open data-testid="debug">
      <summary>{translator(lang)('debug')}</summary>
      <table>
        <thead><tr><th /><th>median</th><th>max</th><th>n</th><th>target</th></tr></thead>
        <tbody>
          {ROWS.map(([label, from, to, own, target]) => {
            const s = summarise(session.timings.turns, from, to, own);
            return (
              <tr key={label}>
                <td>{label}</td>
                <td>{s ? Math.round(s.median) : ''}</td>
                <td>{s ? Math.round(s.worst) : ''}</td>
                <td>{s?.count ?? 0}</td>
                <td>{target}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <small>voice bytes received: {bytes}</small>
    </details>
  );
}
