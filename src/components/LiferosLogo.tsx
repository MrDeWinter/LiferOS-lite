import React, { useEffect, useState } from 'react';

const LOGO = '/liferos-logo.svg';

/**
 * LiferOS's logo (public/liferos-logo.svg), shown beside its name; LiferCompanion's icon is the same drawing.
 * A picture that fails to load is never asked for again by the page, so a logo asked for while LiferOS's server was
 * busy after a cold boot (2026-12-03) stayed a broken picture until a reload: it's asked again, a few times.
 */
export const LiferosLogo: React.FC = () => {
  const [tries, setTries] = useState(0);
  const [waiting, setWaiting] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => {
      setWaiting(false);
      setTries((n) => n + 1);
    }, Math.min(30_000, 2000 * 2 ** tries));
    return () => window.clearTimeout(timer);
  }, [waiting, tries]);
  if (waiting) return <span className="app-logo" aria-hidden="true" />;
  return (
    <img
      className="app-logo"
      src={tries ? `${LOGO}?try=${tries}` : LOGO}
      alt=""
      aria-hidden="true"
      onError={() => {
        if (tries < 6) setWaiting(true);
      }}
    />
  );
};

/** "LiferOS", with the "OS" in the logo's green. */
export const LiferosName: React.FC = () => (
  <>
    Lifer<span className="brand-os">OS</span>
  </>
);
