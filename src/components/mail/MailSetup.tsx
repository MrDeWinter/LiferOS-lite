import React, { useState } from 'react';
import { Lock, Mail, Server } from 'lucide-react';
import type { DiscoveredServers, MailAccount, MailServer } from '../../lib/mail/types';
import { discoverServers, testMailbox } from '../../lib/mail/relay';
import { newMailAccountId } from '../../lib/mail/accounts';

/**
 * Adding a mailbox: your email address, then LiferOS finds its servers (big
 * providers, the domain's own settings, or the mail host behind it), asks only
 * for the password, and tests both servers before saving. Everything is kept on
 * this device.
 */
export const MailSetup: React.FC<{
  defaultName: string;
  onDone: (account: MailAccount) => void;
  onCancel?: () => void;
}> = ({ defaultName, onDone, onCancel }) => {
  const [email, setEmail] = useState('');
  const [name, setName] = useState(defaultName);
  const [found, setFound] = useState<DiscoveredServers | null>(null);
  const [password, setPassword] = useState('');
  const [editing, setEditing] = useState(false);
  const [username, setUsername] = useState('');
  const [imap, setImap] = useState<MailServer>({ host: '', port: 993, secure: true });
  const [smtp, setSmtp] = useState<MailServer>({ host: '', port: 465, secure: true });
  const [busy, setBusy] = useState<null | 'finding' | 'connecting'>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const find = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('finding');
    setProblem(null);
    try {
      const servers = await discoverServers(email.trim());
      setFound(servers);
      setImap(servers.imap);
      setSmtp(servers.smtp);
      setUsername(servers.username);
      setEditing(servers.found === 'guess');
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!found) return;
    setBusy('connecting');
    setProblem(null);
    const account: MailAccount = {
      id: newMailAccountId(),
      email: email.trim().toLowerCase(),
      name: name.trim(),
      username: username.trim() || email.trim(),
      password,
      imap: { ...imap, host: imap.host.trim(), secure: imap.port === 993 },
      smtp: { ...smtp, host: smtp.host.trim(), secure: smtp.port === 465 },
      sentAutomatically: found.sentAutomatically,
      signature: '',
      addedAt: new Date().toISOString(),
    };
    try {
      const tested = await testMailbox(account);
      // Sending may have worked on the other usual port: keep the one that did.
      onDone({ ...account, smtp: tested.smtp });
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error));
      setEditing(true);
    } finally {
      setBusy(null);
    }
  };

  const server = (label: string, value: MailServer, set: (s: MailServer) => void, ports: number[]) => (
    <div className="mail-setup__server">
      <label className="crm-form__field" data-wide="">
        <span className="crm-form__label">{label}</span>
        <span className="crm-input-group">
          <input className="crm-input" value={value.host} onChange={(e) => set({ ...value, host: e.target.value })} aria-label={`${label} address`} spellCheck={false} />
          <select className="crm-input crm-select" value={value.port} onChange={(e) => set({ ...value, port: Number(e.target.value), secure: Number(e.target.value) === 993 || Number(e.target.value) === 465 })} aria-label={`${label} port`}>
            {ports.map((p) => (
              <option key={p} value={p}>
                Port {p}
              </option>
            ))}
          </select>
        </span>
      </label>
    </div>
  );

  return (
    <div className="mail-setup">
      <div className="mail-setup__card">
        <div className="mail-setup__icon" aria-hidden="true">
          <Mail size={20} />
        </div>
        {!found ? (
          <form onSubmit={find} className="crm-form" aria-labelledby="mail-setup-title">
            <h2 id="mail-setup-title" className="t-title3 mail-setup__title" data-wide="">
              Add a mailbox
            </h2>
            <p className="mail-setup__lead" data-wide="">
              Read and write your email in LiferOS. Your mail stays on your mail server; LiferOS only connects to it.
            </p>
            <label className="crm-form__field" data-wide="">
              <span className="crm-form__label">Email address</span>
              <input className="crm-input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
            </label>
            <label className="crm-form__field" data-wide="">
              <span className="crm-form__label">Your name, as people see it</span>
              <input className="crm-input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
            </label>
            {problem && (
              <p className="crm-banner mail-setup__problem" data-tone="error" role="alert" data-wide="">
                {problem}
              </p>
            )}
            <div className="mail-setup__buttons" data-wide="">
              {onCancel && (
                <button type="button" className="btn-modern-secondary" onClick={onCancel}>
                  Cancel
                </button>
              )}
              <button type="submit" className="btn-modern-primary" disabled={busy !== null}>
                {busy === 'finding' ? 'Finding your mail server…' : 'Continue'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={connect} className="crm-form" aria-labelledby="mail-setup-title">
            <h2 id="mail-setup-title" className="t-title3 mail-setup__title" data-wide="">
              Sign in to {email.trim()}
            </h2>
            <p className="mail-setup__lead" data-wide="">
              {found.found === 'guess'
                ? 'LiferOS couldn’t look up this domain’s mail servers, so these are the usual addresses. Your email provider’s help pages have the right ones if connecting fails.'
                : `Found your mail server: ${imap.host}.`}
            </p>
            {found.note && (
              <p className="crm-banner" data-tone="info" data-wide="">
                {found.note}
              </p>
            )}
            <label className="crm-form__field" data-wide="">
              <span className="crm-form__label">Password</span>
              <input className="crm-input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" autoFocus />
            </label>
            <p className="mail-setup__privacy" data-wide="">
              <Lock size={12} /> Kept on this device only. It goes to your mail server through LiferOS’s mail relay, which keeps nothing.
            </p>
            {editing ? (
              <>
                <label className="crm-form__field" data-wide="">
                  <span className="crm-form__label">Username</span>
                  <input className="crm-input" value={username} onChange={(e) => setUsername(e.target.value)} spellCheck={false} />
                </label>
                {server('Incoming mail (IMAP)', imap, setImap, [993, 143])}
                {server('Outgoing mail (SMTP)', smtp, setSmtp, [465, 587])}
              </>
            ) : (
              <button type="button" className="mail-setup__change" onClick={() => setEditing(true)} data-wide="">
                <Server size={13} /> Change servers
              </button>
            )}
            {problem && (
              <p className="crm-banner mail-setup__problem" data-tone="error" role="alert" data-wide="">
                {problem}
              </p>
            )}
            <div className="mail-setup__buttons" data-wide="">
              <button
                type="button"
                className="btn-modern-secondary"
                onClick={() => {
                  setFound(null);
                  setProblem(null);
                  setPassword('');
                }}
              >
                Back
              </button>
              <button type="submit" className="btn-modern-primary" disabled={busy !== null}>
                {busy === 'connecting' ? 'Connecting…' : 'Connect'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
