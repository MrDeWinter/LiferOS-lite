import React from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { usePeople } from '../../lib/people';
import { useOpenWorld } from '../../lib/worlds/useWorld';
import { MapStage } from './MapStage';
import { TimelineStage } from './TimelineStage';
import { TreeStage } from './TreeStage';

/**
 * A world's map, timeline or relation tree inside a card's text: `<div data-world-map="<id>">`,
 * `data-world-timeline` or `data-world-tree`, drawn as the thing itself (live as anyone changes it), with zoom and
 * reset when the pointer is on it and Open to go to the whole of it. Typing "/" and choosing Map, Timeline or Tree
 * puts one in (the card editor asks which, through `storage.<node>.ask`).
 */

export type BlockKind = 'map' | 'timeline' | 'tree';
export const BLOCK_NODE: Record<BlockKind, string> = { map: 'worldMap', timeline: 'worldTimeline', tree: 'worldTree' };

const BlockView: React.FC<NodeViewProps & { kind: BlockKind }> = ({ node, selected, kind }) => {
  const { me } = usePeople();
  const ow = useOpenWorld(me.id);
  const id = String(node.attrs.itemId ?? '');
  const map = kind === 'map' ? ow?.mapsById.get(id) : undefined;
  const timeline = kind === 'timeline' ? ow?.timelinesById.get(id) : undefined;
  const tree = kind === 'tree' ? ow?.treesById.get(id) : undefined;
  return (
    <NodeViewWrapper className="world-mapblock" data-selected={selected ? '' : undefined} contentEditable={false} data-drag-handle="">
      {ow && map ? (
        <MapStage ow={ow} map={map} mode="block" />
      ) : ow && timeline ? (
        <TimelineStage ow={ow} timeline={timeline} mode="block" />
      ) : ow && tree ? (
        <TreeStage ow={ow} tree={tree} mode="block" />
      ) : (
        <div className="world-mapblock__missing">A {kind === 'tree' ? 'relation tree' : kind} that isn’t in this world any more.</div>
      )}
    </NodeViewWrapper>
  );
};

function blockNode(kind: BlockKind) {
  const attr = `data-world-${kind}`;
  return Node.create({
    name: BLOCK_NODE[kind],
    group: 'block',
    atom: true,
    draggable: true,
    selectable: true,
    addAttributes() {
      return {
        itemId: {
          default: null,
          parseHTML: (el) => el.getAttribute(attr),
          renderHTML: (attrs) => ({ [attr]: attrs.itemId }),
        },
      };
    },
    addStorage() {
      return { ask: null as (() => void) | null };
    },
    parseHTML() {
      return [{ tag: `div[${attr}]` }];
    },
    renderHTML({ HTMLAttributes }) {
      return ['div', mergeAttributes(HTMLAttributes)];
    },
    addNodeView() {
      return ReactNodeViewRenderer((props: NodeViewProps) => <BlockView {...props} kind={kind} />);
    },
  });
}

export const WorldMapBlock = blockNode('map');
export const WorldTimelineBlock = blockNode('timeline');
export const WorldTreeBlock = blockNode('tree');
