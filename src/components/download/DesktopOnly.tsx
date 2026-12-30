import React from 'react';
import { Download } from 'lucide-react';
import type { WingTab } from '../../types';
import { WING_ITEMS } from '../CommandPalette';
import { isWebEdition, openDownload } from '../../lib/edition';
import './download.css';

/** What each desktop wing is, for someone meeting it on the website. */
const ABOUT: Partial<Record<WingTab, string>> = {
  intelligence:
    'Odin is a live 3D globe: flights, ships, satellites, weather, world news and markets, with a voice assistant that flies you anywhere. It runs on your computer, where its data services and keys are.',
  automation: 'Automation builds workflows that run by themselves, connecting hundreds of apps. It runs on your computer.',
  company:
    'The Company is your AI workforce: agents with roles, tasks and budgets that work for you across LiferOS. It runs on your computer, with the AI you connect there.',
};

/** A wing that lives on the person's computer, as the website shows it. */
export const DesktopOnlyWing: React.FC<{ tab: WingTab }> = ({ tab }) => {
  const wing = WING_ITEMS.find((w) => w.value === tab);
  return (
    <section className="desktop-only hud-panel" aria-labelledby="desktop-only-title">
      <span className="desktop-only__icon" aria-hidden="true">
        {wing?.icon}
      </span>
      <h1 id="desktop-only-title" className="t-title2">
        {wing?.label ?? 'This'} is in the desktop app
      </h1>
      <p className="desktop-only__text">{ABOUT[tab] ?? 'This part of LiferOS runs on your computer.'}</p>
      <button type="button" className="btn-modern-primary" onClick={openDownload}>
        <Download size={15} aria-hidden="true" />
        Get the desktop app
      </button>
      <p className="desktop-only__note t-footnote">Your Workspace, CRM, Mail, The Temple and the Academy work right here.</p>
    </section>
  );
};

/** A sentence for a part that needs the desktop app, with the way to get it on the website. */
export const DesktopOnlyNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <span className="desktop-only-note">
    {children}
    {isWebEdition && (
      <>
        {' '}
        <button type="button" className="desktop-only-note__link" onClick={openDownload}>
          Get the desktop app
        </button>
      </>
    )}
  </span>
);
