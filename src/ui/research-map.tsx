'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { EraId } from '../contracts/research-eras';

export interface ResearchMapNode {
  id: string;
  name: string;
  era: EraId;
  lane: number;
  requires: readonly string[];
  status: string;
}
interface MapPosition { x: number; y: number; row: number; lane: number; width: number; height: number; stub?: boolean }
interface MapBounds { left: number; top: number; right: number; bottom: number }
const idOrder = new Intl.Collator('en', { numeric: true });
const dense = { width: 120, height: 44, laneWidth: 144, rowHeight: 62 };
const full = { width: 188, height: 124, laneWidth: 216, rowHeight: 166 };
export const RESEARCH_MAP_BUTTON_LIMIT = 120;

/** Order each era independently, leaving a distinct band for outside prerequisites. */
export function graphLayout<T extends ResearchMapNode>(nodes: readonly T[], laneCount: number, era: EraId | 'all', compact: boolean, catalogue: readonly T[] = nodes) {
  const dimensions = compact ? dense : full;
  const width = dimensions.laneWidth * laneCount;
  const positions = new Map<string, MapPosition>();
  const ordered: T[] = [];
  const sections: { era: EraId; top: number }[] = [];
  const byId = new Map(nodes.map(node => [node.id, node]));
  let top = 10;
  if (era !== 'all') {
    const prerequisites = new Set(nodes.flatMap(node => node.requires.filter(parent => !byId.has(parent))));
    const stubs = catalogue.filter(node => node.era < era && prerequisites.has(node.id)).sort((a, b) => a.era - b.era || idOrder.compare(a.id, b.id));
    const perRow = Math.max(1, Math.floor((width - 8) / dense.laneWidth));
    stubs.forEach((node, index) => {
      const column = index % perRow, row = Math.floor(index / perRow);
      positions.set(node.id, { lane: column, row, x: column * dense.laneWidth + 8, y: top + row * dense.rowHeight, width: dense.width, height: dense.height, stub: true });
      ordered.push(node);
    });
    top += Math.ceil(stubs.length / perRow) * dense.rowHeight;
  }
  const eras = era === 'all' ? [...new Set(nodes.map(node => node.era))].sort((a, b) => a - b) : [era];
  for (const group of eras) {
    if (era === 'all') { sections.push({ era: group, top }); top += 30; }
    const groupNodes = nodes.filter(node => node.era === group);
    const ranks = new Map<string, number>();
    const visiting = new Set<string>();
    function rank(node: T): number {
      const known = ranks.get(node.id);
      if (known !== undefined) return known;
      if (visiting.has(node.id)) return 0;
      visiting.add(node.id);
      let next = 0;
      for (const id of node.requires) {
        const parent = byId.get(id);
        if (parent?.era === group) next = Math.max(next, rank(parent) + 1);
      }
      visiting.delete(node.id);
      ranks.set(node.id, next);
      return next;
    }
    groupNodes.forEach(rank);
    groupNodes.sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)! || a.lane - b.lane || idOrder.compare(a.id, b.id));
    const nextRow = Array.from({ length: laneCount }, () => 0);
    for (const node of groupNodes) {
      const lane = Math.max(0, Math.min(laneCount - 1, node.lane));
      let row = nextRow[lane];
      for (const parent of node.requires) {
        const position = positions.get(parent);
        if (byId.get(parent)?.era === group && position) row = Math.max(row, position.row + 1);
      }
      positions.set(node.id, { lane, row, x: lane * dimensions.laneWidth + 10, y: top + row * dimensions.rowHeight, width: dimensions.width, height: dimensions.height });
      nextRow[lane] = row + 1;
    }
    groupNodes.sort((a, b) => positions.get(a.id)!.y - positions.get(b.id)!.y || a.lane - b.lane);
    ordered.push(...groupNodes);
    top += Math.max(1, ...nextRow) * dimensions.rowHeight;
  }
  return { positions, ordered, sections, laneWidth: dimensions.laneWidth, rowHeight: dimensions.rowHeight, canvasWidth: width, canvasHeight: top };
}

export function windowResearchMap<T extends ResearchMapNode>(layout: ReturnType<typeof graphLayout<T>>, bounds: MapBounds, keep?: string) {
  const near = layout.ordered.filter(node => {
    const p = layout.positions.get(node.id)!;
    return p.x < bounds.right && p.x + p.width > bounds.left && p.y < bounds.bottom + layout.rowHeight && p.y + p.height > bounds.top - layout.rowHeight;
  });
  if (keep) {
    const focus = layout.ordered.find(node => node.id === keep);
    if (focus) return [focus, ...near.filter(node => node.id !== keep).slice(0, RESEARCH_MAP_BUTTON_LIMIT - 1)];
  }
  return near.slice(0, RESEARCH_MAP_BUTTON_LIMIT);
}

export function visibleResearchEdges<T extends ResearchMapNode>(layout: ReturnType<typeof graphLayout<T>>, rendered: readonly T[], pathIds: ReadonlySet<string>, selectedId: string) {
  const byId = new Map(rendered.map(node => [node.id, node]));
  return rendered.flatMap(node => node.requires.flatMap(parent => {
    const source = byId.get(parent);
    const from = layout.positions.get(parent), to = layout.positions.get(node.id);
    if (!source || !from || !to || to.stub || from.y >= to.y) return [];
    const x1 = from.x + from.width / 2, y1 = from.y + from.height;
    const x2 = to.x + to.width / 2, y2 = to.y - 3, bend = y1 + Math.min(13, (y2 - y1) / 2);
    const selected = (pathIds.has(node.id) && pathIds.has(parent)) || parent === selectedId;
    return [{ from: parent, to: node.id, d: `M ${x1} ${y1} V ${bend} H ${x2} V ${y2}`,
      className: (selected ? 'is-selected ' : '') + (source.status === 'complete' ? 'is-satisfied' : 'is-unmet') }];
  }));
}

type MapLane = { id: string; name: string; icon: React.ComponentType<{size?: number; 'aria-hidden'?: boolean | 'true'}> };
interface ResearchMapProps<T extends ResearchMapNode> {
  nodes: readonly T[];
  catalogue: readonly T[];
  lanes: readonly MapLane[];
  era: EraId | 'all';
  eraName: (era: EraId) => string;
  selectedId: string;
  pathIds: ReadonlySet<string>;
  relatedIds: ReadonlySet<string>;
  matchIds: ReadonlySet<string>;
  filtered: boolean;
  visible: boolean;
  zoom: number;
  locate: { id: string; revision: number } | null;
  onPanElement?: (element: HTMLDivElement | null) => void;
  statusText: (node: T) => string;
  statusIcon: (node: T) => ReactNode;
  description: (node: T) => string;
  progress: (node: T) => number | null;
  onSelect: (id: string, crossEra: boolean) => void;
}

export function ResearchMap<T extends ResearchMapNode>({ nodes, catalogue, lanes, era, eraName, selectedId, pathIds, relatedIds, matchIds, filtered, visible, zoom, locate, onPanElement, statusText, statusIcon, description, progress, onSelect }: ResearchMapProps<T>) {
  const id = useId(), map = useRef<HTMLDivElement>(null), canvas = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);
  const [viewport, setViewport] = useState<MapBounds>({ left: 0, top: 0, right: 1300, bottom: 680 });
  const [focused, setFocused] = useState<string>();
  const compact = era === 'all' || zoom === 0.5;
  const layout = useMemo(() => graphLayout(nodes, lanes.length, era, compact, catalogue), [nodes, lanes.length, era, compact, catalogue]);

  const measure = useCallback(() => {
    if (!map.current || !canvas.current || !map.current.clientHeight) return;
    const box = map.current.getBoundingClientRect(), plot = canvas.current.getBoundingClientRect();
    const left = (box.left - plot.left) / zoom, top = (box.top - plot.top) / zoom;
    const next = { left, top, right: left + map.current.clientWidth / zoom, bottom: top + map.current.clientHeight / zoom };
    setViewport(old => old.left === next.left && old.top === next.top && old.right === next.right && old.bottom === next.bottom ? old : next);
  }, [zoom]);

  useEffect(() => {
    if (!visible || !map.current) return;
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(map.current);
    return () => observer.disconnect();
  }, [visible, measure, layout]);
  const rendered = windowResearchMap(layout, viewport, focused);
  const edges = visibleResearchEdges(layout, rendered, pathIds, selectedId);
  const counts = lanes.map((_, i) => catalogue.filter(node => (era === 'all' || node.era === era) && node.lane === i));
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    const button = canvas.current?.querySelector<HTMLButtonElement>('[data-research-map-id="' + CSS.escape(pendingFocus.current) + '"]');
    if (!button) return;
    pendingFocus.current = null;
    button.focus({ preventScroll: true });
  });
  function bringIntoView(targetId: string) {
    const p = layout.positions.get(targetId);
    const scrollArea = map.current, plot = canvas.current;
    if (!p || !scrollArea || !plot) return;
    const plotBox = plot.getBoundingClientRect(), viewBox = scrollArea.getBoundingClientRect();
    const left = plotBox.left - viewBox.left + p.x * zoom;
    const top = plotBox.top - viewBox.top + p.y * zoom;
    if (top < 64 || top + p.height * zoom > scrollArea.clientHeight) scrollArea.scrollTop = Math.max(0, scrollArea.scrollTop + top - 67);
    if (left < 0 || left + p.width * zoom > scrollArea.clientWidth) scrollArea.scrollLeft = Math.max(0, scrollArea.scrollLeft + left - 10);
    pendingFocus.current = targetId;
    setFocused(targetId);
    measure();
  }
  const located = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!visible || !locate || located.current === locate.revision || !layout.positions.has(locate.id)) return;
    located.current = locate.revision;
    bringIntoView(locate.id);
  });
  function keydown(event: KeyboardEvent<HTMLButtonElement>, node: T) {
    const i = layout.ordered.findIndex(item => item.id === node.id);
    const position = layout.positions.get(node.id)!;
    const offsets = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
    const step = offsets[event.key as keyof typeof offsets];
    if (!step && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const adjacent = step && layout.ordered.filter(candidate => {
      const p = layout.positions.get(candidate.id)!;
      return event.key === 'ArrowUp' || event.key === 'ArrowDown' ? p.lane === position.lane && Math.sign(p.y - position.y) === step
        : Math.sign(p.x - position.x) === step;
    }).sort((a, b) => {
      const ap = layout.positions.get(a.id)!, bp = layout.positions.get(b.id)!;
      return event.key === 'ArrowUp' || event.key === 'ArrowDown' ? Math.abs(ap.y - position.y) - Math.abs(bp.y - position.y)
        : Math.abs(ap.x - position.x) - Math.abs(bp.x - position.x) || Math.abs(ap.y - position.y) - Math.abs(bp.y - position.y);
    })[0];
    const target = event.key === 'Home' ? layout.ordered[0] : event.key === 'End' ? layout.ordered.at(-1) : adjacent || layout.ordered[i + step];
    if (!target) return;
    const p = layout.positions.get(target.id)!;
    bringIntoView(target.id);
    if (!p.stub) onSelect(target.id, false);
  }

  return <div className="research-tree-map-scroll" ref={element => { map.current = element; onPanElement?.(element); }} tabIndex={0} role="region" aria-label="Research map pan area" onScroll={measure} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(undefined); }}>
    <div className="research-tree-scaled-map" style={{ zoom }}>
      <div className="research-tree-lane-headings" style={{ width: layout.canvasWidth, gridTemplateColumns: `repeat(${lanes.length}, ${layout.laneWidth}px)` }}>
        {lanes.map((lane, i) => <div key={lane.id} className={'research-tree-lane-heading lane-' + i}><lane.icon size={16} aria-hidden="true" /><span>{lane.name}<small>{counts[i].filter(node => node.status === 'complete').length} / {counts[i].length} researched</small></span></div>)}
      </div>
      <div className="research-tree-canvas" ref={canvas} style={{ width: layout.canvasWidth, height: layout.canvasHeight }}>
        {lanes.map((lane, i) => <div key={lane.id} className={'research-tree-lane lane-' + i} style={{ left: i * layout.laneWidth, width: layout.laneWidth }} />)}
        {layout.sections.map(section => <h4 className="research-map-era-heading" key={section.era} style={{ top: section.top }}>Era {section.era} · {eraName(section.era)}</h4>)}
        <svg className="research-tree-edges" width={layout.canvasWidth} height={layout.canvasHeight} aria-hidden="true">
          <defs><marker id={id + '-arrow'} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 1 1 L 6 4 L 1 7" fill="none" stroke="context-stroke" strokeWidth="1.4" /></marker></defs>
          {edges.map(edge => <path key={edge.from + ':' + edge.to} data-research-from={edge.from} data-research-to={edge.to}
            d={edge.d} className={edge.className} markerEnd={'url(#' + id + '-arrow)'} />)}
        </svg>
        {rendered.map(node => {
          const p = layout.positions.get(node.id)!, active = selectedId === node.id, isCompact = compact || p.stub;
          const xp = progress(node);
          return <button key={node.id} type="button" data-research-map-id={node.id} data-earlier-era={p.stub ? node.era : undefined}
            className={'research-tree-node status-' + node.status + (active ? ' is-selected' : '') + (relatedIds.has(node.id) && !active ? ' is-related' : '') + (filtered && !matchIds.has(node.id) ? ' is-context' : '') + (isCompact ? ' compact-research-node' : '')}
            style={{ left: p.x, top: p.y, width: p.width, height: p.height }} aria-pressed={active} aria-controls="research-tree-details" aria-label={node.id + ': ' + node.name + '. ' + statusText(node) + (p.stub ? '. From era ' + node.era : '')}
            title={description(node)} onFocus={() => setFocused(node.id)} onClick={() => onSelect(node.id, !!p.stub)} onKeyDown={event => keydown(event, node)}>
            {p.stub ? <span>From era {node.era} · {node.id}</span> : <span className="research-tree-node-top">{!isCompact && <span>{node.id}</span>}<span className={'research-tree-status status-' + node.status}>{statusIcon(node)}{!isCompact && statusText(node)}</span></span>}
            <strong>{node.name}</strong>{!isCompact && <><span className="research-tree-node-detail">{description(node)}</span>{xp !== null && <progress aria-label={node.name + ' combined research progress'} value={xp} max={10000} />}</>}
          </button>;
        })}
      </div>
    </div>
  </div>;
}
