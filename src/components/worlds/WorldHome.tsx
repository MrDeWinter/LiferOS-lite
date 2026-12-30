import React from 'react';
import { BookOpen, Map as MapIcon, MapPinned, PenLine, Sparkles, UserPlus } from 'lucide-react';
import { typeOf, TYPE_COLOR_VAR } from '../../lib/worlds/model';
import { openBeside, openCardPage, openMap, openStory, setWorldsNav } from '../../lib/worlds/nav';
import { chapterHeads, draftOf } from '../../lib/worlds/writing';
import type { OpenWorld } from '../../lib/worlds/useWorld';
import { CardFace, TypeGlyph } from './WorldIcon';
import { WorldGraph } from './WorldGraph';
import { usePeople } from '../../lib/people';

const ago = (iso: string) => {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} minutes ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'yesterday' : days < 7 ? `${days} days ago` : new Date(iso).toLocaleDateString();
};

/** A world's home: its cover, where you were, what changed lately, and its cards by type. */
export const WorldHome: React.FC<{ ow: OpenWorld; onNewCard: (typeId?: string) => void }> = ({ ow, onNewCard }) => {
  const { world, cards } = ow;
  const { me } = usePeople();
  const recent = [...cards].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
  const tops = world.types.filter((t) => !t.parentId);
  const countOf = (typeId: string) => cards.filter((c) => c.typeId === typeId || typeOf(world, c.typeId)?.parentId === typeId).length;
  const firstType = (re: RegExp) => tops.find((t) => re.test(t.name))?.id ?? tops[0]?.id;
  return (
    <div className="world-pad">
      <header className="world-cover" style={{ ['--world-hue' as string]: String(world.hue) }}>
        <svg viewBox="0 0 1200 220" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 150 C150 130 260 170 400 150 S650 120 800 145 1050 165 1200 140" />
          <path d="M0 172 C160 152 280 192 420 170 S660 142 820 166 1060 186 1200 160" />
          <path d="M0 194 C170 176 290 212 440 192 S680 166 840 188 1070 206 1200 182" />
        </svg>
        <div className="world-cover__text">
          <div className="world-cover__eyebrow">World{world.genre ? ` · ${world.genre.replace(/-/g, ' ')}` : ''}</div>
          <h1>{world.name}</h1>
          {world.description && <p>{world.description}</p>}
        </div>
      </header>

      {cards.length === 0 && ow.maps.length === 0 && ow.stories.length === 0 ? (
        <section className="world-firststeps">
          <h2 className="world-section__title">Start here</h2>
          <div className="world-firststeps__grid">
            <button type="button" className="surface-card world-step" disabled={!ow.canEdit} onClick={() => onNewCard(firstType(/charac|person|people/i))}>
              <UserPlus size={18} />
              <strong>Add your first character</strong>
              <span className="t-subheadline">Who the story follows. Their name links wherever you write it.</span>
            </button>
            <button type="button" className="surface-card world-step" disabled={!ow.canEdit} onClick={() => onNewCard(firstType(/place|location/i))}>
              <MapPinned size={18} />
              <strong>Add a place</strong>
              <span className="t-subheadline">Where it happens. Places can hold other places.</span>
            </button>
            <button type="button" className="surface-card world-step" disabled={!ow.canEdit} onClick={() => setWorldsNav({ view: 'stories', side: [] })}>
              <BookOpen size={18} />
              <strong>Start writing</strong>
              <span className="t-subheadline">The story set in this world, chapter by chapter. Its names link by themselves as you write.</span>
            </button>
            <button type="button" className="surface-card world-step" disabled={!ow.canEdit} onClick={() => setWorldsNav({ view: 'maps', side: [] })}>
              <MapIcon size={18} />
              <strong>Bring in a map</strong>
              <span className="t-subheadline">Your own picture of the world: put your cards on it as pins and draw its regions.</span>
            </button>
            <button type="button" className="surface-card world-step" disabled={!ow.canEdit} onClick={() => onNewCard()}>
              <PenLine size={18} />
              <strong>Anything else</strong>
              <span className="t-subheadline">A group, a thing, an event: every card has a type you can shape in World settings.</span>
            </button>
          </div>
        </section>
      ) : (
        <div className="world-homegrid">
          <section className="surface-card">
            <h2 className="world-section__title">Carry on</h2>
            {(() => {
              const last = [...ow.chaptersById.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
              const story = last && ow.storiesById.get(last.storyId);
              if (!last || !story) return null;
              const head = chapterHeads(ow.chaptersOf(story.id)).get(last.id);
              return (
                <button type="button" className="world-carry" onClick={() => openStory(story.id, last.id)}>
                  <span className="world-face" style={{ width: 34, height: 34 }} aria-hidden="true">
                    <BookOpen size={15} />
                  </span>
                  <span>
                    <span className="t-headline" style={{ display: 'block' }}>
                      {head}: {last.title}
                    </span>
                    <span className="t-subheadline">
                      {story.name} · {draftOf(last).words.toLocaleString()} words · changed {ago(last.updatedAt)}
                    </span>
                  </span>
                </button>
              );
            })()}
            {recent.slice(0, 3).map((c) => (
              <button key={c.id} type="button" className="world-carry" onClick={() => openCardPage(c.id)}>
                <CardFace card={c} type={typeOf(world, c.typeId)} size={34} />
                <span>
                  <span className="t-headline" style={{ display: 'block' }}>{c.name}</span>
                  <span className="t-subheadline">
                    {typeOf(world, c.typeId)?.name} · changed {ago(c.updatedAt)}
                  </span>
                </span>
              </button>
            ))}
          </section>
          <section className="surface-card">
            <h2 className="world-section__title">In this world</h2>
            <div className="world-typecounts">
              {tops.map((t) => (
                <button key={t.id} type="button" className="world-typecount" style={{ ['--world-tone' as string]: TYPE_COLOR_VAR[t.color] }} onClick={() => setWorldsNav({ view: 'cards', typeFilter: t.id, side: [] })}>
                  <TypeGlyph icon={t.icon} size={16} />
                  <strong>{countOf(t.id)}</strong>
                  <span>{t.plural}</span>
                </button>
              ))}
            </div>
          </section>
          {ow.maps.length > 0 && (
            <section className="surface-card">
              <h2 className="world-section__title">Maps</h2>
              {[...ow.maps].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3).map((m) => (
                <button key={m.id} type="button" className="world-carry" onClick={() => openMap(m.id)}>
                  <span className="world-sidebar__mapthumb" style={{ width: 34, height: 34, borderRadius: 8, ...(m.thumb ? { backgroundImage: `url(${m.thumb})` } : {}) }} aria-hidden="true">
                    {!m.thumb && <MapIcon size={14} />}
                  </span>
                  <span>
                    <span className="t-headline" style={{ display: 'block' }}>{m.name}</span>
                    <span className="t-subheadline">
                      {m.pins.length} {m.pins.length === 1 ? 'pin' : 'pins'} · changed {ago(m.updatedAt)}
                    </span>
                  </span>
                </button>
              ))}
            </section>
          )}
          {cards.length > 1 && (
            <div className="world-homegrid__wide">
              <WorldGraph ow={ow} personId={me.id} />
            </div>
          )}
          {ow.spotted.length > 0 && ow.canEdit && (
            <section className="surface-card world-homegrid__wide">
              <h2 className="world-section__title">
                <Sparkles size={12} /> Names in your writing that aren’t cards yet
              </h2>
              <div className="world-chiprow">
                {ow.spotted.slice(0, 12).map((s) => (
                  <button key={s.name} type="button" className="crm-chip world-spotchip" onClick={() => openBeside(`spot:${s.name}`)}>
                    {s.name} <span className="t-footnote">×{s.count}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
};
