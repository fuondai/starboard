import { textIn } from '../../../shared/languages';
import {
  BaseEdge, Handle, Position, ReactFlow, ReactFlowProvider,
  useInternalNode, useReactFlow, useViewport,
  type Edge, type EdgeProps, type Node, type NodeProps,
} from '@xyflow/react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { arrange, currentTopicId, type Column, type Relation } from '../../../shared/layout';
import { decidedLinks } from '../../../shared/votes';
import { CARD_WIDTH, type Card, type Lang, type Poll } from '../../../shared/types';
import { RELATION, translator, type T } from '../i18n';
import { session } from '../net/session';
import { useSession } from '../net/useSession';
import { usePrefs } from '../prefs';
import { CardView } from './CardView';
import { CloseIcon, FitIcon, MinusIcon, PlusIcon } from './icons';
import { personStyle, Planet } from './Planet';
import { PollView } from './Votes';
import { WorldNet } from './WorldNet';

const PAD = 16;
const HEAD = 90;
const COLUMN = CARD_WIDTH + PAD * 2;
const STEP = COLUMN + 60;
/** Between two cards: room for a label if the lower one answers the upper one, else a short line. */
const GAP = { label: 56, plain: 30 };
const LANE = 9;
/** Free space around the content; the idea box and captions float at the bottom. */
const EDGE = { top: 28, side: 32, bottom: 112 };

type RelationView = Relation & { number: number };
type CardNodeType = Node<{ card: Card; number: number; lang: Lang; hideOriginal: boolean; mine: boolean; first: boolean; relations: RelationView[] }, 'card'>;
type LiveNodeType = Node<{ name: string; color: number; text: string; first: boolean }, 'live'>;
type TopicNodeType = Node<{ title: string; count: string; state: Column['state']; stateLabel: string; urgent: string; height: number; active: boolean; arrow: boolean; tone: number }, 'topic'>;
type PollNodeType = Node<{ poll: Poll; lang: Lang; first: boolean }, 'poll'>;
type BoardNode = CardNodeType | LiveNodeType | PollNodeType | TopicNodeType;
type FarEdgeType = Edge<{ type: Relation['type']; lane: number }, 'far'>;

const handles = (
  <>
    <Handle type="target" position={Position.Right} isConnectable={false} />
    <Handle type="source" position={Position.Right} isConnectable={false} />
  </>
);

const showCard = (id: string) => window.dispatchEvent(new CustomEvent('starboard:focus', { detail: id }));

function RelationLabel({ relation, lang }: { relation: RelationView; lang: Lang }) {
  const t = translator(lang);
  const { type, number, targetId, linkId, settled } = relation;
  return (
    <span className={`edge-label ${type} ${settled ? 'settled' : ''} nodrag nopan`}>
      <button type="button" className="edge-target" title={t('show_card', { n: number })} onClick={() => showCard(targetId)}>{t(RELATION[type], { n: number })}</button>
      <button type="button" className="edge-remove" aria-label={t('remove_link')} title={t('remove_link')} onClick={() => session.send({ type: 'remove_link', linkId })}><CloseIcon size={14} /></button>
    </span>
  );
}

/** The line up to the card above. It belongs to the lower card, so the two always move together. */
function JoinLine({ relation, lang }: { relation?: RelationView; lang?: Lang }) {
  return (
    <div className={`join ${relation?.type ?? 'next'}`} style={{ height: relation ? GAP.label : GAP.plain }}>
      {relation && lang && <RelationLabel relation={relation} lang={lang} />}
    </div>
  );
}

const CardNode = memo(function CardNode({ data: { first, relations, ...card } }: NodeProps<CardNodeType>) {
  const near = relations.find((r) => r.near);
  const far = relations.filter((r) => !r.near);
  return (
    <>
      {handles}
      {!first && <JoinLine relation={near} lang={card.lang} />}
      <CardView {...card}>
        {far.length > 0 && <div className="card-relations">{far.map((r) => <RelationLabel key={r.linkId} relation={r} lang={card.lang} />)}</div>}
      </CardView>
    </>
  );
});

function LiveNode({ data }: NodeProps<LiveNodeType>) {
  return (
    <>
      {!data.first && <JoinLine />}
      <div className="card live" style={{ ...personStyle(data.color), width: CARD_WIDTH }}>
        <header><Planet color={data.color} size={24} /> <strong className="person">{data.name}</strong></header>
        <p className="card-text">{data.text}</p>
      </div>
    </>
  );
}

function PollNode({ data }: NodeProps<PollNodeType>) {
  return <>{!data.first && <JoinLine />}<PollView poll={data.poll} lang={data.lang} /></>;
}

/** Every column has its own tone, and the link to the next column runs from one tone to the other. */
const toneStyle = (tone: number) => ({ '--t': `var(--t${tone % 5})`, '--next': `var(--t${(tone + 1) % 5})` }) as CSSProperties;

function TopicNode({ data }: NodeProps<TopicNodeType>) {
  return (
    <section className={`topic ${data.active ? 'active' : ''}`} data-testid="topic" style={{ ...toneStyle(data.tone), width: COLUMN, height: data.height }}>
      <h2 title={data.title}>{data.title}</h2>
      <p>
        <span>{data.count}</span>
        {data.state && <span className={`topic-state ${data.state}`}>{data.stateLabel}</span>}
        {data.urgent && <span className="topic-state urgent">{data.urgent}</span>}
      </p>
      {data.arrow && <i className="topic-link" aria-hidden="true" />}
    </section>
  );
}

/** Two related cards that do not stand next to each other: a bracket along the side of the column. */
function FarEdge({ source, target, data }: EdgeProps<FarEdgeType>) {
  const a = useInternalNode(source);
  const b = useInternalNode(target);
  if (!a || !b || !data) return null;
  const point = (n: typeof a) => ({ x: n.internals.positionAbsolute.x + CARD_WIDTH, y: n.internals.positionAbsolute.y + (n.measured.height ?? 120) / 2 });
  const [top, bottom] = [point(a), point(b)].sort((p, q) => p.y - q.y);
  const x = Math.max(top.x, bottom.x) + PAD + 8 + data.lane * LANE;
  const cut = 9;
  const path = `M${top.x} ${top.y}H${x - cut}L${x} ${top.y + cut}V${bottom.y - cut}L${x - cut} ${bottom.y}H${bottom.x}`;
  return (
    <g className={`far-edge ${data.type}`}>
      <BaseEdge path={path} />
      <path d={path} className="pulse" pathLength={100} />
      <circle cx={top.x} cy={top.y} r="4" />
      <circle cx={bottom.x} cy={bottom.y} r="4" />
    </g>
  );
}

/** Keeps the topic names in sight when the board has scrolled past them. */
function TopicPins({ topics }: { topics: TopicNodeType[] }) {
  const { x, y, zoom } = useViewport();
  if (y > -20 * zoom) return null;
  return topics
    .filter(({ data }) => data.title && data.height * zoom + y > 60)
    .map(({ id, position, data }) => (
      <div key={id} className={`topic-pin ${data.active ? 'active' : ''}`} style={{ ...toneStyle(data.tone), left: position.x * zoom + x, width: COLUMN * zoom }} aria-hidden="true">
        <strong>{data.title}</strong>
        {data.state && <span className={`topic-state ${data.state}`} >{data.stateLabel}</span>}
      </div>
    ));
}

const nodeTypes = { card: CardNode, live: LiveNode, poll: PollNode, topic: TopicNode };
const edgeTypes = { far: FarEdge };

/** Turns the arrangement into nodes with positions. Heights are the real, measured ones. */
function build(columns: Column[], cards: Card[], heights: Map<string, number>, live: { id: string; name: string; color: number; text: string }[], polls: Poll[], current: string | null, view: { t: T; lang: Lang; hideOriginal: boolean; you: string | null }) {
  const { t, lang } = view;
  const byId = new Map(cards.map((c) => [c.id, c]));
  const numbers = new Map(cards.map((c, i) => [c.id, i + 1]));
  const nodes: BoardNode[] = [];
  const edges: FarEdgeType[] = [];
  const list: (Column | null)[] = columns.length ? columns : live.length || polls.length ? [null] : [];
  const topics = new Set(columns.map((c) => c.topic?.id));
  list.forEach((column, index) => {
    const x = index * STEP;
    const topic = column?.topic ?? null;
    let y = topic ? HEAD : PAD;
    let first = true;
    const height = (id: string) => heights.get(id) ?? 120;
    const add = (labelled: boolean) => {
      const start = first;
      if (!start) y += labelled ? GAP.label : GAP.plain;
      first = false;
      return { position: { x: x + PAD, y }, first: start };
    };
    let lane = 0;
    column?.cardIds.forEach((id) => {
      const card = byId.get(id)!;
      const relations = (column.relations.get(id) ?? []).map((relation) => ({ ...relation, number: numbers.get(relation.targetId)! }));
      const { position, first: start } = add(relations.some((r) => r.near));
      nodes.push({ id, type: 'card', position, draggable: card.topicId !== null, data: { card, number: numbers.get(id)!, lang, hideOriginal: view.hideOriginal, mine: card.authorId === view.you, first: start, relations } });
      for (const far of relations.filter((r) => !r.near)) edges.push({ id: far.linkId, source: far.targetId, target: id, type: 'far', data: { type: far.type, lane: lane++ % 4 } });
      y += height(id);
    });
    const active = (topic?.id ?? null) === current;
    // A poll stands below the cards of its topic, or of the current one if that topic is gone.
    for (const poll of polls.filter((p) => !column || (topics.has(p.topicId ?? '') ? p.topicId === topic?.id : active))) {
      const { position, first: start } = add(false);
      nodes.push({ id: poll.id, type: 'poll', position, draggable: false, data: { poll, lang, first: start } });
      y += height(poll.id);
    }
    if (active || !column) {
      for (const person of live) {
        const { position, first: start } = add(false);
        nodes.push({ id: person.id, type: 'live', position, draggable: false, data: { ...person, first: start } });
        y += height(person.id);
      }
    }
    const urgent = column?.cardIds.filter((id) => byId.get(id)!.urgent).length ?? 0;
    nodes.push({
      id: `topic-${topic?.id ?? 'none'}`, type: 'topic', position: { x, y: 0 }, draggable: false, selectable: false, zIndex: -1,
      data: {
        title: topic ? textIn(topic.title, lang) : '',
        count: topic ? t(column!.cardIds.length === 1 ? 'one_idea' : 'idea_count', { n: column!.cardIds.length }) : '',
        state: column?.state ?? null, stateLabel: column?.state ? t(`topic_${column.state}`) : '',
        urgent: urgent ? t('urgent_count', { n: urgent }) : '', height: y + PAD, active: active && list.length > 1, arrow: index < list.length - 1, tone: index,
      },
    });
  });
  return { nodes, edges, count: list.length };
}

function Flow({ lang }: { lang: Lang }) {
  const { room, you, captions } = useSession();
  const { hideOriginals } = usePrefs();
  const t = translator(lang);
  const flow = useReactFlow<BoardNode>();
  const wrapper = useRef<HTMLDivElement>(null);
  const [measured, setMeasured] = useState<Map<string, { width: number; height: number }>>(new Map());
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const cards = room?.cards ?? [];

  const live = Object.entries(captions).flatMap(([id, caption]) => {
    const person = room?.participants.find((p) => p.id === id);
    return person ? [{ id: `live-${id}`, name: person.name, color: person.color, text: caption.text }] : [];
  });
  const polls = room?.polls ?? [];
  const people = room?.participants.filter((p) => p.online).length ?? 0;
  const columns = useMemo(() => arrange(cards, room?.links ?? [], room?.topics ?? [], decidedLinks(polls, people)), [room?.cards, room?.links, room?.topics, room?.polls, people]);
  const current = currentTopicId(cards);
  const layout = useMemo(
    () => build(columns, cards, new Map([...measured].map(([id, size]) => [id, size.height])), live, polls, current, { t, lang, hideOriginal: hideOriginals, you }),
    [columns, cards, measured, captions, room?.polls, current, lang, hideOriginals, you],
  );
  const nodes = layout.nodes.map((node) => ({
    ...node, measured: measured.get(node.id),
    ...(drag?.id === node.id ? { position: { x: drag.x, y: drag.y }, dragging: true, zIndex: 50 } : {}),
  })) as BoardNode[];

  /** Shows everything at a readable size, or, when it does not fit, the end of the current topic. */
  const follow = useCallback((all: boolean) => {
    const stage = wrapper.current;
    const list = layoutRef.current;
    if (!stage || list.nodes.length === 0) return;
    const w = stage.clientWidth - EDGE.side * 2;
    const h = stage.clientHeight - EDGE.top - EDGE.bottom;
    const topics = list.nodes.filter((n): n is TopicNodeType => n.type === 'topic');
    const width = (list.count - 1) * STEP + COLUMN;
    const height = Math.max(...topics.map((n) => n.data.height));
    const zoom = Math.min(1, Math.max(all ? 0.2 : 0.74, Math.min(w / width, h / height)));
    const now = topics.find((n) => n.data.active) ?? topics[topics.length - 1];
    const x = width * zoom <= w + 1 ? EDGE.side + (w - width * zoom) / 2 : Math.max(EDGE.side + w - width * zoom, Math.min(EDGE.side, EDGE.side + w - (now.position.x + COLUMN) * zoom));
    const y = height * zoom <= h ? EDGE.top : Math.min(EDGE.top, EDGE.top + h - now.data.height * zoom);
    void flow.setViewport({ x, y, zoom }, { duration: 350 });
  }, [flow]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const shape = layout.nodes.map((n) => `${n.id}:${n.position.x}:${n.type === 'topic' ? n.data.height : ''}`).join();
  useEffect(() => {
    const timer = setTimeout(() => follow(false), 80);
    return () => clearTimeout(timer);
  }, [shape, follow]);
  useEffect(() => {
    const observer = new ResizeObserver(() => follow(false));
    observer.observe(wrapper.current!);
    return () => observer.disconnect();
  }, [follow]);

  // A summary source chip asks the board to show one card.
  useEffect(() => {
    const focus = (event: Event) => {
      const id = (event as CustomEvent<string>).detail;
      void flow.fitView({ nodes: [{ id }], maxZoom: 1, padding: '20%', duration: 400 });
    };
    window.addEventListener('starboard:focus', focus);
    return () => window.removeEventListener('starboard:focus', focus);
  }, [flow]);

  /** Dropping a card on another column files it there; dropping it right of the last one opens a new topic. */
  const drop = (id: string, x: number) => {
    setDrag(null);
    const index = Math.round((x - PAD) / STEP);
    const card = cards.find((c) => c.id === id);
    if (!card) return;
    if (index >= columns.length) {
      if ((columns.find((c) => c.topic?.id === card.topicId)?.cardIds.length ?? 0) > 1) session.send({ type: 'move_card', cardId: id, topicId: null });
      return;
    }
    const topic = columns[Math.max(0, index)]?.topic;
    if (topic && topic.id !== card.topicId) session.send({ type: 'move_card', cardId: id, topicId: topic.id });
  };

  return (
    <div className="board" ref={wrapper}>
      <ReactFlow<BoardNode, FarEdgeType>
        nodes={nodes}
        edges={layout.edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={(changes) => {
          // Only the measured sizes matter here; positions always come from the arrangement.
          const sizes = changes.applyTo(nodes).flatMap(({ id, measured: m }) => (m?.width && m.height ? [[id, { width: m.width, height: m.height }] as const] : []));
          setMeasured((old) => (sizes.every(([id, m]) => old.get(id)?.width === m.width && old.get(id)?.height === m.height) ? old : new Map([...old, ...sizes])));
        }}
        onNodeDrag={(_, node) => setDrag({ id: node.id, ...node.position })}
        onNodeDragStop={(_, node) => drop(node.id, node.position.x)}
        nodesConnectable={false}
        deleteKeyCode={null}
        selectionKeyCode={null}
        panActivationKeyCode={null}
        disableKeyboardA11y
        minZoom={0.15}
        maxZoom={1.6}
      />
      <TopicPins topics={layout.nodes.filter((n): n is TopicNodeType => n.type === 'topic')} />
      {layout.nodes.length === 0 && (
        <div className="board-empty">
          <WorldNet />
          <h2>{t('board_empty_title')}</h2>
          <p>{t('board_empty')}</p>
        </div>
      )}
      <div className="board-controls">
        <button type="button" className="icon-btn" title={t('zoom_in')} aria-label={t('zoom_in')} onClick={() => void flow.zoomIn()}><PlusIcon /></button>
        <button type="button" className="icon-btn" title={t('zoom_out')} aria-label={t('zoom_out')} onClick={() => void flow.zoomOut()}><MinusIcon /></button>
        <button type="button" className="icon-btn" title={t('fit_all')} aria-label={t('fit_all')} onClick={() => follow(true)}><FitIcon /></button>
      </div>
    </div>
  );
}

export function Board({ lang }: { lang: Lang }) {
  return (
    <ReactFlowProvider>
      <Flow lang={lang} />
    </ReactFlowProvider>
  );
}
