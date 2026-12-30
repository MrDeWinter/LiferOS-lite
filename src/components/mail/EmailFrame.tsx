import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MailMessage } from '../../lib/mail/types';
import { emailDocument } from '../../lib/mail/display';

const isDark = () => document.documentElement.classList.contains('dark');

/**
 * An email in its sealed frame: nothing in it can run (no scripts, forms or
 * frames; the frame isn't allowed scripts at all), links open in a new tab, and
 * pictures from the web load only when you choose. It grows to fit the email.
 */
export const EmailFrame: React.FC<{ message: MailMessage; showPictures: boolean }> = ({ message, showPictures }) => {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(120);
  const [dark, setDark] = useState(isDark);
  const doc = emailDocument(message, { showPictures, dark });

  // Follow LiferOS's look (plain-text emails are drawn in it).
  useEffect(() => {
    const watcher = new MutationObserver(() => setDark(isDark()));
    watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => watcher.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    let observer: ResizeObserver | null = null;
    const fit = () => {
      const body = el.contentDocument?.body;
      if (!body) return;
      setHeight(Math.max(80, Math.ceil(el.contentDocument!.documentElement.scrollHeight)));
      observer?.disconnect();
      observer = new ResizeObserver(() => setHeight(Math.max(80, Math.ceil(el.contentDocument?.documentElement.scrollHeight ?? 80))));
      observer.observe(body);
    };
    el.addEventListener('load', fit);
    return () => {
      el.removeEventListener('load', fit);
      observer?.disconnect();
    };
  }, [doc]);

  return (
    <iframe
      ref={frame}
      className="mail-frame"
      title={`Email: ${message.subject || '(no subject)'}`}
      // No allow-scripts: nothing in an email can run. Same origin only lets LiferOS measure its height.
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={doc}
      style={{ height }}
      data-plain={message.html ? undefined : ''}
    />
  );
};
