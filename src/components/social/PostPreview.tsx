import React from 'react';
import type { PersonId } from '../../types';
import { PROVIDERS } from '../../lib/social/providers';
import { richText } from '../../lib/social/richText';
import { resolveText, type VariableContext } from '../../lib/social/variables';
import type { PostVersion, SocialAccount } from '../../lib/social/types';
import { FileText } from 'lucide-react';
import { useSocialData } from '../../lib/social/store';
import { AccountAvatar, Thumb } from './parts';

/**
 * How a post will look on one account's network: its name and handle, the words with links, hashtags and mentions
 * coloured as the network colours them, variables filled in, pictures in a grid, and a thread as its messages in a
 * row. A close picture, not a copy of the network's own screen.
 */

export const PostPreview: React.FC<{ personId: PersonId; account: SocialAccount; version: PostVersion; context: VariableContext }> = ({ personId, account, version, context }) => {
  const { media } = useSocialData(personId);
  return (
  <article className="social-preview" data-network={account.provider} aria-label={`Preview on ${PROVIDERS[account.provider].name}`}>
    {version.parts.map((part, i) => {
      const words = resolveText(part.text, account, context);
      return (
        <div key={i} className="social-preview__message">
          <div className="social-preview__side">
            <AccountAvatar account={account} size={36} />
            {i < version.parts.length - 1 && <span className="social-preview__thread" aria-hidden="true" />}
          </div>
          <div className="social-preview__body">
            <p className="social-preview__who">
              <strong>{account.name}</strong> <span>{account.handle}</span>
            </p>
            {words ? (
              <p className="social-preview__text">
                {richText(words).map((piece, j) => (piece.kind === 'plain' ? <React.Fragment key={j}>{piece.text}</React.Fragment> : <span key={j} className="social-preview__rich" data-kind={piece.kind}>{piece.text}</span>))}
              </p>
            ) : (
              <p className="social-preview__text social-preview__text--empty">Nothing written yet</p>
            )}
            {part.poll && (
              <div className="social-preview__poll">
                <strong>{part.poll.question || 'Your question'}</strong>
                {part.poll.options.map((option, k) => (
                  <span key={k}>{option || `Answer ${k + 1}`}</span>
                ))}
                <small>
                  {part.poll.days === 1 ? '1 day' : `${part.poll.days} days`} left
                </small>
              </div>
            )}
            {part.documentId && (
              <div className="social-preview__document">
                <FileText size={18} aria-hidden="true" />
                <span>{media.find((m) => m.id === part.documentId)?.alt || media.find((m) => m.id === part.documentId)?.name || 'Document'}</span>
              </div>
            )}
            {part.mediaIds.length > 0 && (
              <div className="social-preview__pictures" data-count={Math.min(part.mediaIds.length, 4)}>
                {part.mediaIds.slice(0, 4).map((id) => (
                  <Thumb key={id} personId={personId} id={id} className="social-preview__picture" />
                ))}
              </div>
            )}
          </div>
        </div>
      );
    })}
  </article>
  );
};
