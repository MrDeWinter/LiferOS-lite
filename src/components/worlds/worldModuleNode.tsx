import React, { lazy, Suspense, useEffect, useState } from 'react';
import { Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { cleanModule, MODULE_ATTRS, moduleWords, type WorldModule } from '../../lib/worlds/modules';

/**
 * A world as a module in an ordinary page: `<div data-world-module="<world>" data-show=… data-item=…
 * data-type=… data-size=… data-era=… data-label=…>🌍 words</div>`. The words stay in the page's HTML for exports,
 * search, the phone and anyone who can't open the world; the editor draws it live (`WorldModuleView`, loaded only
 * when a page has one). "/" → World and Insert → World… put one in through `liferos:open-world-module`.
 */

const WorldModuleView = lazy(() => import('./WorldModuleView').then((m) => ({ default: m.WorldModuleView })));

/** Whether the page can be changed now (a page open to view only, or Viewing, can't). */
function useEditable(editor: NodeViewProps['editor']): boolean {
  const [editable, setEditable] = useState(editor.isEditable);
  useEffect(() => {
    const check = () => setEditable(editor.isEditable);
    editor.on('update', check);
    editor.on('transaction', check);
    return () => {
      editor.off('update', check);
      editor.off('transaction', check);
    };
  }, [editor]);
  return editable;
}

const View: React.FC<NodeViewProps> = ({ node, selected, editor, updateAttributes, deleteNode }) => {
  const editable = useEditable(editor);
  const mod = cleanModule(node.attrs as Partial<Record<keyof WorldModule, unknown>>);
  return (
    <NodeViewWrapper className="world-module-block" data-selected={selected ? '' : undefined} contentEditable={false}>
      {mod ? (
        <Suspense fallback={<div className="world-module"><p className="world-module__note">{moduleWords(mod)}</p></div>}>
          <WorldModuleView module={mod} editable={editable} onChange={(next) => updateAttributes(next)} onRemove={deleteNode} />
        </Suspense>
      ) : (
        <div className="world-module">
          <p className="world-module__note">A world that can’t be read here.</p>
        </div>
      )}
    </NodeViewWrapper>
  );
};

export const WorldModuleNode = Node.create({
  name: 'worldModule',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    const keys = Object.keys(MODULE_ATTRS) as (keyof typeof MODULE_ATTRS)[];
    return Object.fromEntries(
      keys.map((k) => [
        k,
        {
          default: null,
          parseHTML: (el: HTMLElement) => el.getAttribute(MODULE_ATTRS[k]),
          renderHTML: (attrs: Record<string, unknown>) => (attrs[k] ? { [MODULE_ATTRS[k]]: String(attrs[k]) } : {}),
        },
      ]),
    );
  },
  parseHTML() {
    return [{ tag: `div[${MODULE_ATTRS.world}]` }];
  },
  renderHTML({ HTMLAttributes, node }) {
    return ['div', HTMLAttributes, moduleWords({ label: String(node.attrs.label ?? '') })];
  },
  renderText({ node }) {
    return moduleWords({ label: String(node.attrs.label ?? '') });
  },
  addNodeView() {
    return ReactNodeViewRenderer(View);
  },
});
