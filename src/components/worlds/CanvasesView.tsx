import React, { useEffect, useState } from 'react';
import { Frame, Plus } from 'lucide-react';
import { CrmDialog, DialogButtons, FormField, TextInput } from '../crm/forms';
import { usePeople } from '../../lib/people';
import * as K from '../../lib/worlds/canvas';
import { mapId } from '../../lib/worlds/maps';
import { openCanvas } from '../../lib/worlds/nav';
import { saveCanvas } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { paint } from './CanvasStage';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The world's canvases as a list, each with a small sketch of what's on it. */
export const CanvasesView: React.FC<{ ow: OpenWorld }> = ({ ow }) => {
  const [making, setMaking] = useState(false);
  return (
    <div className="world-pad">
      {!ow.canvases.length ? (
        <section className="world-firststeps">
          <h2 className="world-section__title">Canvas</h2>
          <div className="world-emptymap surface-card">
            <Frame size={22} aria-hidden="true" />
            <strong>Start a canvas</strong>
            <span className="t-subheadline">An open board to plan on: a frame for each act, notes for scenes, the world’s cards and maps placed where they matter, arrows for what causes what, and a pen for the rest.</span>
            <button type="button" className="btn-modern-primary" disabled={!ow.canEdit} onClick={() => setMaking(true)}>
              <Plus size={14} /> New canvas
            </button>
          </div>
        </section>
      ) : (
        <div className="world-maps">
          {ow.canvases.map((c) => (
            <button
              key={c.id}
              type="button"
              className="world-mapcard surface-card world-canvascard"
              onClick={() => openCanvas(c.id)}
            >
              <CanvasSketch canvas={c} />
              <span className="world-mapcard__text">
                <strong>{c.name}</strong>
                <span className="t-footnote">{K.canvasSummary(c)}</span>
              </span>
            </button>
          ))}
          {ow.canEdit && (
            <button type="button" className="world-mapcard world-mapcard--new" onClick={() => setMaking(true)}>
              <Plus size={18} /> New canvas
            </button>
          )}
        </div>
      )}
      <NewCanvasDialog open={making} onOpenChange={setMaking} ow={ow} />
    </div>
  );
};

/** A canvas drawn small: frames, notes and the rest as boxes, drawings and arrows as lines. */
const CanvasSketch: React.FC<{ canvas: K.WorldCanvas }> = ({ canvas }) => {
  const byId = new Map(canvas.objects.map((o) => [o.id, o]));
  const box = K.unionOf(canvas.objects.map((o) => K.boundsOf(byId, o)));
  if (!box) return <span className="world-canvascard__sketch world-canvascard__sketch--empty" aria-hidden="true"><Frame size={20} /></span>;
  const pad = Math.max(box.w, box.h) * 0.04;
  return (
    <svg className="world-canvascard__sketch" viewBox={`${box.x - pad} ${box.y - pad} ${box.w + pad * 2} ${box.h + pad * 2}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      {K.drawOrder(canvas.objects)
        .slice(0, 400)
        .map((o) => {
          if (o.kind === 'stroke') return <path key={o.id} d={K.strokeLine(o)} fill="none" stroke={paint(o.color)} strokeWidth={o.size} strokeOpacity={o.tool === 'highlighter' ? 0.4 : 1} />;
          if (o.kind === 'arrow') return <path key={o.id} d={K.arrowPath(byId, o).d} fill="none" stroke={paint(o.color)} strokeWidth={Math.max(2, box.w / 300)} />;
          if (!K.isBoxed(o)) return null;
          const fill = o.kind === 'note' ? o.color : o.kind === 'frame' ? 'none' : o.kind === 'shape' ? paint(o.fill, 'fill') : 'var(--bg-card-hover)';
          return <rect key={o.id} x={o.x} y={o.y} width={o.w} height={o.h} rx={Math.min(o.w, o.h) * 0.06} fill={fill} stroke={o.kind === 'frame' ? 'var(--text-muted)' : 'none'} strokeWidth={Math.max(2, box.w / 300)} />;
        })}
    </svg>
  );
};

const NewCanvasDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld }> = ({ open, onOpenChange, ow }) => {
  const { me } = usePeople();
  const [name, setName] = useState('');
  const [start, setStart] = useState<K.CanvasStart>('blank');
  const [problem, setProblem] = useState('');
  useEffect(() => {
    if (open) {
      setName('');
      setStart('blank');
      setProblem('');
    }
  }, [open]);
  return (
    <CrmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New canvas"
      width={520}
      onSubmit={async () => {
        if (!name.trim()) return;
        try {
          const c = { ...K.newCanvas({ id: mapId('canvas'), worldId: ow.world.id, name: name.trim(), by: me.id, at: new Date().toISOString() }), objects: K.starterObjects(start, mapId) };
          await saveCanvas(c);
          onOpenChange(false);
          openCanvas(c.id);
        } catch (e) {
          setProblem(errorText(e));
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Make the canvas" disabled={!name.trim()} />}
    >
      <FormField label="Name" wide>
        <TextInput autoFocus value={name} maxLength={K.CANVAS_LIMITS.name} placeholder="Plotting book two" onChange={(e) => setName(e.target.value)} />
      </FormField>
      <div className="world-tree__presets" data-wide="">
        {K.CANVAS_STARTS.map((s) => (
          <button key={s} type="button" className="world-tree__preset" aria-pressed={start === s} onClick={() => setStart(s)}>
            <strong>{K.START_NAMES[s].name}</strong>
            <span className="t-footnote">{K.START_NAMES[s].says}</span>
          </button>
        ))}
      </div>
      {problem && <p className="world-problem">{problem}</p>}
    </CrmDialog>
  );
};
