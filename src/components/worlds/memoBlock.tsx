import React, { useEffect, useRef, useState } from 'react';
import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { Mic, Pause, Play, Square, TextCursorInput, Trash2 } from 'lucide-react';
import { usePeople } from '../../lib/people';
import { startRecording, transcribeRecording } from '../../lib/worlds/dictation';
import { putWorldFile, removeWorldFile, worldFileBlob, worldFileUrl } from '../../lib/worlds/store';
import { useOpenWorld } from '../../lib/worlds/useWorld';

/**
 * A voice memo in a card's or chapter's text: `<div data-world-memo="<file id>" data-seconds data-said>`.
 * Typing "/" and choosing Voice memo puts an empty one in, which records right there; the sound is kept as one of the
 * world's files, and Whisper on this computer writes down what was said (shown under it, and put into the text with
 * "Put the words in the text"). A memo is the author's own note: books and sites leave it out.
 */

const MAX_SECONDS = 10 * 60;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

const MemoView: React.FC<NodeViewProps> = ({ node, updateAttributes, deleteNode, editor, getPos }) => {
  const { me } = usePeople();
  const ow = useOpenWorld(me.id);
  const fileId = (node.attrs.fileId as string | null) ?? null;
  const seconds = Number(node.attrs.seconds) || 0;
  const said = String(node.attrs.said ?? '');
  const [state, setState] = useState<'idle' | 'recording' | 'saving'>('idle');
  const [stage, setStage] = useState('');
  const [elapsed, setElapsed] = useState(0);
  const [playing, setPlaying] = useState(false);
  const rec = useRef<Awaited<ReturnType<typeof startRecording>> | null>(null);
  const started = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const editable = editor.isEditable && !!ow?.canEdit;

  useEffect(() => () => {
    rec.current?.cancel();
    audio.current?.pause();
  }, []);
  useEffect(() => {
    if (state !== 'recording') return;
    const t = window.setInterval(() => {
      const s = (Date.now() - started.current) / 1000;
      setElapsed(s);
      if (s >= MAX_SECONDS) void stop();
    }, 250);
    return () => window.clearInterval(t);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const record = async () => {
    try {
      setStage('');
      rec.current = await startRecording();
      started.current = Date.now();
      setElapsed(0);
      setState('recording');
    } catch (e) {
      setStage(e instanceof DOMException && e.name === 'NotAllowedError' ? 'The microphone isn’t allowed for LiferOS in this browser.' : errorText(e));
    }
  };
  const stop = async () => {
    const r = rec.current;
    if (!r || !ow) return;
    rec.current = null;
    setState('saving');
    const length = Math.round((Date.now() - started.current) / 1000);
    try {
      const blob = await r.stop();
      setStage('Keeping the recording…');
      const id = await putWorldFile(ow.world.id, blob);
      updateAttributes({ fileId: id, seconds: length, at: new Date().toISOString() });
      try {
        const text = await transcribeRecording(blob, setStage);
        updateAttributes({ said: text || '' });
        setStage(text ? '' : 'Nothing could be made out in it.');
      } catch (e) {
        setStage(`The recording is kept; its words couldn’t be written down here (${errorText(e)}).`);
      }
    } catch (e) {
      setStage(errorText(e));
    }
    setState('idle');
  };
  const play = async () => {
    if (!ow || !fileId) return;
    if (playing) {
      audio.current?.pause();
      return;
    }
    const url = await worldFileUrl(ow.world.id, fileId);
    if (!url) return setStage('The recording couldn’t be had here.');
    if (!audio.current || audio.current.src !== url) {
      audio.current?.pause();
      audio.current = new Audio(url);
      audio.current.onended = () => setPlaying(false);
      audio.current.onpause = () => setPlaying(false);
      audio.current.onplay = () => setPlaying(true);
    }
    void audio.current.play().catch((e) => setStage(errorText(e)));
  };
  /** A memo made on the phone with the computer out of reach has no words yet: Whisper here writes them down. */
  const writeDown = async () => {
    if (!ow || !fileId) return;
    setState('saving');
    try {
      const blob = await worldFileBlob(ow.world.id, fileId);
      if (!blob) throw new Error('The recording couldn’t be had here.');
      const text = await transcribeRecording(blob, setStage);
      updateAttributes({ said: text || '' });
      setStage(text ? '' : 'Nothing could be made out in it.');
    } catch (e) {
      setStage(errorText(e));
    }
    setState('idle');
  };
  const remove = async () => {
    audio.current?.pause();
    if (ow && fileId) void removeWorldFile(ow.world.id, fileId).catch(() => {});
    deleteNode();
  };
  const putWords = () => {
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (pos == null || !said) return;
    editor
      .chain()
      .focus()
      .insertContentAt(pos + node.nodeSize, { type: 'paragraph', content: [{ type: 'text', text: said }] })
      .run();
  };

  return (
    <NodeViewWrapper className="world-memo" contentEditable={false} data-drag-handle="">
      <div className="world-memo__row">
        {fileId ? (
          <button type="button" className="icon-btn world-memo__play" aria-label={playing ? 'Pause the memo' : 'Play the memo'} onClick={() => void play()}>
            {playing ? <Pause size={14} /> : <Play size={14} />}
          </button>
        ) : state === 'recording' ? (
          <button type="button" className="icon-btn world-memo__rec" data-on="" aria-label="Stop recording" onClick={() => void stop()}>
            <Square size={13} />
          </button>
        ) : (
          <button type="button" className="icon-btn world-memo__rec" aria-label="Record a voice memo" disabled={!editable || state === 'saving'} onClick={() => void record()}>
            <Mic size={14} />
          </button>
        )}
        <span className="world-memo__what">
          <strong>Voice memo</strong>
          <span className="t-footnote">{fileId ? clock(seconds) : state === 'recording' ? `Recording… ${clock(elapsed)}` : state === 'saving' ? 'Saving…' : editable ? 'Press the microphone and speak; press the square to stop.' : 'Nothing recorded yet.'}</span>
        </span>
        {fileId && !said && editable && state === 'idle' && (
          <button type="button" className="btn-modern-ghost" onClick={() => void writeDown()}>
            <TextCursorInput size={13} /> Write down its words
          </button>
        )}
        {fileId && said && editable && (
          <button type="button" className="btn-modern-ghost" onClick={putWords} title="Puts what was said in the text, after the memo">
            <TextCursorInput size={13} /> Put the words in the text
          </button>
        )}
        {editable && state !== 'recording' && (
          <button type="button" className="icon-btn" aria-label="Delete the memo" title="Delete the memo and its recording" onClick={() => void remove()}>
            <Trash2 size={13} />
          </button>
        )}
      </div>
      {said && <p className="world-memo__said">{said}</p>}
      {stage && (
        <p className="t-footnote" role="status">
          {stage}
        </p>
      )}
    </NodeViewWrapper>
  );
};

export const WorldMemo = Node.create({
  name: 'worldMemo',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return {
      fileId: { default: null, parseHTML: (el) => el.getAttribute('data-world-memo') || null, renderHTML: (a) => ({ 'data-world-memo': a.fileId ?? '' }) },
      seconds: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-seconds')) || 0, renderHTML: (a) => ({ 'data-seconds': String(a.seconds ?? 0) }) },
      said: { default: '', parseHTML: (el) => el.getAttribute('data-said') ?? '', renderHTML: (a) => (a.said ? { 'data-said': a.said } : {}) },
      at: { default: null, parseHTML: (el) => el.getAttribute('data-at'), renderHTML: (a) => (a.at ? { 'data-at': a.at } : {}) },
    };
  },
  addStorage() {
    return { ask: null as (() => void) | null };
  },
  parseHTML() {
    return [{ tag: 'div[data-world-memo]' }];
  },
  renderHTML({ node, HTMLAttributes }) {
    // The words are in the saved text too, so search and agents read them.
    return ['div', mergeAttributes(HTMLAttributes), `Voice memo${node.attrs.said ? `: ${node.attrs.said}` : ''}`];
  },
  addNodeView() {
    return ReactNodeViewRenderer(MemoView);
  },
});

/** Puts an empty memo where the cursor is (from "/" → Voice memo). */
export const insertMemo = (editor: { chain: () => { focus: () => { insertContent: (c: unknown) => { run: () => boolean } } } }) => editor.chain().focus().insertContent({ type: 'worldMemo' }).run();
