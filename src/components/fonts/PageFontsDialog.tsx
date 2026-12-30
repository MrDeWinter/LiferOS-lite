import React, { useEffect, useState } from 'react';
import { RotateCcw, Check } from 'lucide-react';
import { Sheet } from '../ui/Sheet';
import { SegmentedControl } from '../ui/SegmentedControl';
import { FontList } from './FontList';
import { FONT_BY_SLUG, FONT_PAIRINGS } from '../../data/fontshareFonts';
import { fontStack, loadFont } from '../../lib/fonts';
import { updateSettings, useSettings } from '../../lib/settings';

interface PageFontsDialogProps {
  open: boolean;
  onClose: () => void;
  pageTitle: string;
  /** This page's own fonts: undefined = follow the default fonts, '' = the system font, else a Fontshare slug. */
  heading: string | undefined;
  body: string | undefined;
  onChange: (fonts: { heading: string | undefined; body: string | undefined }) => void;
}

/**
 * Fonts for one page: a pairing in one click, or any heading and text font
 * from the Fontshare selection, previewed live before it's applied.
 */
export const PageFontsDialog: React.FC<PageFontsDialogProps> = ({ open, onClose, pageTitle, heading, body, onChange }) => {
  const settings = useSettings();
  const [target, setTarget] = useState<'heading' | 'body'>('heading');
  // What the page actually shows (null = the system font).
  const effHeading = (heading ?? settings.docHeadingFont) || null;
  const effBody = (body ?? settings.docBodyFont) || null;

  useEffect(() => {
    if (!open) return;
    FONT_PAIRINGS.forEach((p) => {
      loadFont(p.heading);
      loadFont(p.body);
    });
    loadFont(effHeading);
    loadFont(effBody);
  }, [open, effHeading, effBody]);

  const isDefault = (settings.docHeadingFont || null) === effHeading && (settings.docBodyFont || null) === effBody;
  const name = (slug: string | null) => (slug ? FONT_BY_SLUG.get(slug)?.name ?? slug : 'LiferOS default');

  return (
    <Sheet open={open} onClose={onClose} title="Fonts for this page" subtitle="Free fonts from Fontshare. Headings and text can use different fonts." width={880} height="min(760px, calc(100dvh - 48px))">
      <div className="page-fonts">
        <div className="page-fonts__left">
          <div className="page-fonts__preview" aria-label="Preview">
            <div className="page-fonts__preview-title" style={{ fontFamily: fontStack(effHeading) }}>
              {pageTitle || 'Untitled page'}
            </div>
            <div className="page-fonts__preview-h2" style={{ fontFamily: fontStack(effHeading) }}>
              A heading looks like this
            </div>
            <p style={{ fontFamily: fontStack(effBody) }}>
              And this is how your writing reads. A good text font disappears while you read it, while the heading font sets the mood of the page.
            </p>
            <div className="page-fonts__names">
              <span>Headings: <b>{name(effHeading)}</b></span>
              <span>Text: <b>{name(effBody)}</b></span>
            </div>
          </div>

          <div className="page-fonts__label">Pairings</div>
          <div className="page-fonts__pairings">
            {FONT_PAIRINGS.map((p) => {
              const active = effHeading === p.heading && effBody === p.body;
              return (
                <button key={p.id} type="button" className="pairing" aria-pressed={active} onClick={() => onChange({ heading: p.heading, body: p.body })}>
                  <span className="pairing__aa" style={{ fontFamily: fontStack(p.heading) }}>Aa</span>
                  <span className="pairing__text">
                    <span className="pairing__name">{p.name}</span>
                    <span className="pairing__fonts" style={{ fontFamily: fontStack(p.body) }}>
                      {FONT_BY_SLUG.get(p.heading)?.name} + {FONT_BY_SLUG.get(p.body)?.name}
                    </span>
                  </span>
                  {active && <Check size={14} className="pairing__check" />}
                </button>
              );
            })}
          </div>

          <div className="page-fonts__actions">
            <button
              type="button"
              className="btn-modern-secondary"
              disabled={isDefault}
              onClick={() => updateSettings({ docHeadingFont: effHeading ?? '', docBodyFont: effBody ?? '' })}
              title="New pages, and pages without their own fonts, will use these"
            >
              {isDefault ? <><Check size={14} /> These are your default fonts</> : 'Use as default for all pages'}
            </button>
            {(heading !== undefined || body !== undefined) && (
              <button type="button" className="btn-modern-ghost" onClick={() => onChange({ heading: undefined, body: undefined })}>
                <RotateCcw size={14} /> Use the default fonts
              </button>
            )}
          </div>
        </div>

        <div className="page-fonts__right">
          <SegmentedControl
            ariaLabel="Which font to change"
            value={target}
            onChange={setTarget}
            style={{ alignSelf: 'flex-start' }}
            options={[
              { value: 'heading', label: 'Headings' },
              { value: 'body', label: 'Text' },
            ]}
          />
          <FontList
            key={target}
            value={target === 'heading' ? effHeading : effBody}
            initialGroup="All"
            sample={target === 'heading' ? 'The quick brown fox' : 'Readable at every size'}
            onChange={(slug) =>
              onChange(target === 'heading' ? { heading: slug ?? '', body } : { heading, body: slug ?? '' })
            }
          />
        </div>
      </div>
    </Sheet>
  );
};
