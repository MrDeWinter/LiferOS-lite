import React, { useEffect, useRef, useState } from 'react';
import { FileArchive, FolderOpen, Upload } from 'lucide-react';
import { CrmDialog, DialogButtons } from '../crm/forms';
import { markdownToHtml } from '../../lib/connector/markdown';
import { cardPicture, imageToDataUrl } from '../../lib/images';
import { planNotes, typeOfNote, type NoteFile, type NotePlan } from '../../lib/worlds/importNotes';
import { LIMITS, newId, type Card, type PropertyDef } from '../../lib/worlds/model';
import { openWorld } from '../../lib/worlds/nav';
import { putWorldItems, saveWorld } from '../../lib/worlds/store';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { importWorldArchive, readWorldZip, worldZip } from '../../lib/worlds/worldZip';

/**
 * Getting a world in and out: the whole world as a zip (Markdown to read anywhere, world.json to bring it
 * back, its pictures if wanted), a world brought back from such a zip as a new world, and notes from Obsidian, Notion
 * or any folder of Markdown made into cards after the author approves the plan.
 */

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const save = (blob: Blob, name: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
};

export const ExportWorldDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld }> = ({ open, onOpenChange, ow }) => {
  const [media, setMedia] = useState(true);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  useEffect(() => {
    if (open) setSaid('');
  }, [open]);
  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title={`${ow.world.name} as a zip`}
      description="Every card, story, map, timeline, family and language as Markdown to read anywhere, and world.json with everything as LiferOS keeps it, to bring it back (Pages → Worlds → New world → From a LiferOS zip). Who it’s shared with and its published sites stay out."
      width={500}
      onSubmit={async () => {
        setBusy(true);
        setSaid('');
        try {
          const { blob, name, report } = await worldZip(ow.world.id, { media });
          save(blob, name);
          setSaid(`Saved: ${report.cards} cards, ${report.stories} stories (${report.chapters} chapters), ${report.maps} maps${media ? `, ${report.files} pictures, sounds and fonts${report.missingFiles ? ` (${report.missingFiles} weren’t on this device)` : ''}` : ''}.`);
        } catch (e) {
          setSaid(errorText(e));
        } finally {
          setBusy(false);
        }
      }}
      footer={<DialogButtons onCancel={() => onOpenChange(false)} submitLabel={busy ? 'Making the zip…' : 'Download the zip'} disabled={busy} />}
    >
      <label className="world-site__check">
        <input type="checkbox" checked={media} onChange={() => setMedia(!media)} /> With its pictures, sounds and fonts (a bigger zip)
      </label>
      {said && <p className="t-callout" role="status">{said}</p>}
    </CrmDialog>
  );
};

/** Brings back a world from a LiferOS zip, as a new world. */
export const ImportWorldZip: React.FC<{ onDone?: () => void }> = ({ onDone }) => {
  const input = useRef<HTMLInputElement>(null);
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" className="btn-modern-secondary" disabled={busy} onClick={() => input.current?.click()}>
        <FileArchive size={13} /> {busy ? 'Bringing it in…' : 'From a LiferOS zip…'}
      </button>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          setBusy(true);
          try {
            const archive = await readWorldZip(file);
            const world = await importWorldArchive(archive, setSaid);
            openWorld(world.id);
            onDone?.();
          } catch (err) {
            setSaid(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      />
      {said && <p className="t-footnote" role="status">{said}</p>}
    </>
  );
};

// ---- Notes from Obsidian, Notion or Markdown --------------------------------------------------------------------------

interface Loaded {
  files: NoteFile[];
  blobs: Map<string, Blob>;
}

async function loadZip(file: File): Promise<Loaded> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(file).catch(() => {
    throw new Error('That zip couldn’t be opened.');
  });
  const files: NoteFile[] = [];
  const blobs = new Map<string, Blob>();
  for (const f of Object.values(zip.files)) {
    if (f.dir) continue;
    // Notion zips its exports inside its own zip.
    if (/\.zip$/i.test(f.name)) {
      const inner = await loadZip(new File([await f.async('blob')], f.name));
      files.push(...inner.files);
      inner.blobs.forEach((b, k) => blobs.set(k, b));
      continue;
    }
    if (/\.(md|csv|markdown)$/i.test(f.name)) files.push({ path: f.name, text: await f.async('string') });
    else if (/\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name)) {
      files.push({ path: f.name });
      blobs.set(f.name, await f.async('blob'));
    }
  }
  return { files, blobs };
}

async function loadFolder(list: FileList): Promise<Loaded> {
  const files: NoteFile[] = [];
  const blobs = new Map<string, Blob>();
  for (const f of [...list]) {
    const path = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    if (/\.(md|csv|markdown)$/i.test(f.name)) files.push({ path, text: await f.text() });
    else if (/\.(png|jpe?g|gif|webp|bmp)$/i.test(f.name)) {
      files.push({ path });
      blobs.set(path, f);
    }
  }
  return { files, blobs };
}

export const ImportNotesDialog: React.FC<{ open: boolean; onOpenChange: (o: boolean) => void; ow: OpenWorld }> = ({ open, onOpenChange, ow }) => {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [plan, setPlan] = useState<NotePlan | null>(null);
  const [types, setTypes] = useState<Record<string, string | null>>({});
  const [fields, setFields] = useState(true);
  const [firstPicture, setFirstPicture] = useState(true);
  const [skipExisting, setSkipExisting] = useState(true);
  const [busy, setBusy] = useState('');
  const [said, setSaid] = useState('');
  const zipInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    setLoaded(null);
    setPlan(null);
    setSaid('');
    setBusy('');
  }, [open]);
  const take = async (l: Loaded) => {
    const p = planNotes(l.files, ow.world);
    if (!p.notes.length) return setSaid('No notes there: LiferOS reads Markdown (.md) files, and Notion’s databases (.csv).');
    setLoaded(l);
    setPlan(p);
    setTypes(Object.fromEntries(p.folders.map((f) => [f.folder, f.typeId ?? ow.world.types.find((t) => !t.parentId)?.id ?? null])));
    setSaid('');
  };
  const existing = new Set(ow.all.map((c) => c.name.toLowerCase()));
  const going = plan ? plan.notes.filter((n) => typeOfNote(n, types, ow.world.types) && !(skipExisting && existing.has(n.name.toLowerCase()))) : [];

  const run = async () => {
    if (!plan || !loaded) return;
    setBusy('Getting the pictures ready…');
    try {
      // Fields become properties of the types they go in (new ones as text).
      let world = ow.world;
      const propFor = new Map<string, string>();
      if (fields) {
        const typesNext = world.types.map((t) => ({ ...t, properties: [...t.properties] }));
        for (const n of going) {
          const typeId = typeOfNote(n, types, world.types)!;
          const t = typesNext.find((x) => x.id === typeId);
          if (!t) continue;
          for (const [k] of n.fields) {
            const key = `${typeId}:${k.toLowerCase()}`;
            if (propFor.has(key)) continue;
            const had = t.properties.find((p) => p.name.toLowerCase() === k.toLowerCase());
            if (had) propFor.set(key, had.id);
            else if (t.properties.length < LIMITS.properties) {
              const def: PropertyDef = { id: newId('p'), name: k.slice(0, 60), kind: 'text' };
              t.properties.push(def);
              propFor.set(key, def.id);
            }
          }
        }
        if (JSON.stringify(typesNext) !== JSON.stringify(world.types)) world = await saveWorld({ ...world, types: typesNext });
      }
      const ids = new Map(going.map((n) => [n.path, newId('card')]));
      const cards: Partial<Card>[] = [];
      let i = 0;
      for (const n of going) {
        i += 1;
        if (i % 10 === 0) setBusy(`Getting notes ready… ${i} of ${going.length}`);
        const pictures = new Map<string, string>();
        for (const path of n.pictures) {
          const blob = loaded.blobs.get(path) ?? [...loaded.blobs.entries()].find(([k]) => k.endsWith(`/${path}`) || k === path)?.[1];
          if (!blob) continue;
          try {
            pictures.set(`picture:${encodeURIComponent(path)}`, await imageToDataUrl(new File([blob], path.split('/').pop() ?? 'picture.png', { type: blob.type || 'image/png' })));
          } catch {
            // a picture this browser can't open is left out
          }
        }
        let picture: string | undefined;
        if (firstPicture && n.pictures[0]) {
          const blob = loaded.blobs.get(n.pictures[0]);
          if (blob) picture = await cardPicture(new File([blob], 'picture.png', { type: blob.type || 'image/png' }), LIMITS.picture).catch(() => undefined);
        }
        const typeId = typeOfNote(n, types, world.types)!;
        const values: Record<string, string> = {};
        for (const [k, v] of n.fields) {
          const id = propFor.get(`${typeId}:${k.toLowerCase()}`);
          if (id && v) values[id] = v.slice(0, LIMITS.value);
        }
        cards.push({
          id: ids.get(n.path)!,
          kind: 'card',
          name: n.name.slice(0, LIMITS.name),
          aliases: n.aliases,
          typeId,
          values,
          html: markdownToHtml(n.body, pictures).slice(0, LIMITS.html),
          ...(picture ? { picture } : {}),
          ...(n.parentPath && ids.get(n.parentPath) ? { parentId: ids.get(n.parentPath) } : {}),
        });
      }
      setBusy(`Making ${cards.length} cards…`);
      const made = await putWorldItems(world.id, cards, (done) => done % 10 === 0 && setBusy(`Making cards… ${done} of ${cards.length}`));
      setBusy('');
      const left = plan.notes.length - going.length;
      setSaid(`Made ${made} ${made === 1 ? 'card' : 'cards'} from ${plan.source === 'notion' ? 'Notion' : plan.source === 'obsidian' ? 'Obsidian' : 'your notes'}.${left ? ` ${left} left out (already here).` : ''}`);
      setPlan(null);
    } catch (e) {
      setBusy('');
      setSaid(errorText(e));
    }
  };

  return (
    <CrmDialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title="Bring in notes"
      description="From an Obsidian vault, a Notion export, or any folder of Markdown: each note becomes a card, its folder its type, a note inside another’s folder part of it, its fields properties, its pictures kept. Links between notes become plain names, which link to their cards by themselves. You see the plan first."
      width={720}
      onSubmit={() => (plan ? void run() : onOpenChange(false))}
      footer={plan ? <DialogButtons onCancel={() => onOpenChange(false)} submitLabel={busy || `Make ${going.length} cards`} disabled={!!busy || !going.length} /> : <DialogButtons onCancel={() => onOpenChange(false)} submitLabel="Close" />}
    >
      {!plan && (
        <div className="world-map__row" data-wide="">
          <button type="button" className="btn-modern-secondary" onClick={() => zipInput.current?.click()}>
            <Upload size={13} /> A zip (Obsidian, Notion)…
          </button>
          <button type="button" className="btn-modern-secondary" onClick={() => folderInput.current?.click()}>
            <FolderOpen size={13} /> A folder…
          </button>
          <input
            ref={zipInput}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              setBusy('Reading the zip…');
              try {
                await take(await loadZip(f));
              } catch (err) {
                setSaid(errorText(err));
              } finally {
                setBusy('');
              }
            }}
          />
          <input
            ref={folderInput}
            type="file"
            hidden
            multiple
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            onChange={async (e) => {
              const list = e.target.files;
              if (!list?.length) return;
              setBusy('Reading the folder…');
              try {
                await take(await loadFolder(list));
              } catch (err) {
                setSaid(errorText(err));
              } finally {
                setBusy('');
                e.target.value = '';
              }
            }}
          />
        </div>
      )}
      {plan && (
        <div className="world-import" data-wide="">
          <p className="t-callout" style={{ margin: 0 }}>
            {plan.notes.length} notes from {plan.source === 'notion' ? 'a Notion export' : plan.source === 'obsidian' ? 'an Obsidian vault' : 'Markdown'}
            {plan.pictures.length ? `, ${plan.pictures.length} pictures` : ''}. Each folder’s notes become cards of the type you choose:
          </p>
          <table className="world-import__table">
            <thead>
              <tr>
                <th>Folder</th>
                <th>Notes</th>
                <th>Become</th>
              </tr>
            </thead>
            <tbody>
              {plan.folders.map((f) => (
                <tr key={f.folder}>
                  <td>{f.folder || '(the top)'}</td>
                  <td>{f.count}</td>
                  <td>
                    <select className="world-plain-select" aria-label={`What ${f.folder || 'the top'}’s notes become`} value={types[f.folder] ?? ''} onChange={(e) => setTypes({ ...types, [f.folder]: e.target.value || null })}>
                      <option value="">Leave them out</option>
                      {ow.world.types.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.parentId ? '  ' : ''}
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <label className="world-site__check">
            <input type="checkbox" checked={fields} onChange={() => setFields(!fields)} /> Their fields become properties (new ones as text)
          </label>
          <label className="world-site__check">
            <input type="checkbox" checked={firstPicture} onChange={() => setFirstPicture(!firstPicture)} /> A note’s first picture becomes its card’s picture
          </label>
          <label className="world-site__check">
            <input type="checkbox" checked={skipExisting} onChange={() => setSkipExisting(!skipExisting)} /> Leave out notes whose card is already here ({plan.notes.filter((n) => existing.has(n.name.toLowerCase())).length})
          </label>
          <details>
            <summary className="t-footnote">The {Math.min(going.length, 40)} first cards</summary>
            <ul className="world-import__list">
              {going.slice(0, 40).map((n) => (
                <li key={n.path}>
                  {n.name}
                  {n.parentPath ? <span className="t-footnote"> · part of {plan.notes.find((x) => x.path === n.parentPath)?.name}</span> : null}
                  {n.fields.length ? <span className="t-footnote"> · {n.fields.length} fields</span> : null}
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
      {(busy || said) && (
        <p className="t-callout" role="status">
          {busy || said}
        </p>
      )}
    </CrmDialog>
  );
};

