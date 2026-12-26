// The whiteboard: one page with the whole class, and a diagram when it helps.
import { barValue, type DiagramItem, type SoloBoard } from '../../../shared/solo';
import type { UiLang } from '../../../shared/languages';

function Label({ item, lang }: { item: DiagramItem; lang: UiLang }) {
  return (
    <span className="sheet-label">
      <span>{item.label[lang]}</span>
      {item.note?.[lang] && <small>{item.note[lang]}</small>}
    </span>
  );
}

function Branch({ items, parent, lang }: { items: DiagramItem[]; parent: number; lang: UiLang }) {
  const children = items.flatMap((item, i) => (item.parent === parent ? [{ item, number: i + 1 }] : []));
  if (children.length === 0) return null;
  return (
    <ul className="sheet-tree">
      {children.map(({ item, number }) => (
        <li key={number}>
          <Label item={item} lang={lang} />
          <Branch items={items} parent={number} lang={lang} />
        </li>
      ))}
    </ul>
  );
}

function Drawing({ board, lang }: { board: SoloBoard; lang: UiLang }) {
  const { diagram, items, unit } = board;
  if (diagram === 'tree') return <Branch items={items} parent={0} lang={lang} />;
  if (diagram === 'steps') {
    return <ol className="sheet-steps">{items.map((item, i) => <li key={i}><Label item={item} lang={lang} /></li>)}</ol>;
  }
  const most = Math.max(...items.map((i) => i.value));
  return (
    <ul className="sheet-bars">
      {items.map((item, i) => (
        <li key={i}>
          <Label item={item} lang={lang} />
          <span className="sheet-track"><i style={{ width: `${(item.value / most) * 78}%` }} /><b>{barValue(item, unit)}</b></span>
        </li>
      ))}
    </ul>
  );
}

export function Sheet({ board, lang }: { board: SoloBoard; lang: UiLang }) {
  return (
    <article className="sheet" data-testid="sheet" lang={lang}>
      <h2>{board.title[lang]}</h2>
      {board.diagram !== 'none' && (
        <section className="sheet-diagram">
          <h3>{board.diagramTitle[lang]}</h3>
          <Drawing board={board} lang={lang} />
        </section>
      )}
      {board.sections.map((section, i) => (
        <section key={i}>
          <h3>{section.heading[lang]}</h3>
          <ul>{section.points.map((point, k) => <li key={k}>{point[lang]}</li>)}</ul>
        </section>
      ))}
    </article>
  );
}
