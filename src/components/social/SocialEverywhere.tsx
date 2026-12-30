import { usePeople } from '../../lib/people';
import { useSocialPublisher } from '../../lib/social/publisher';

/**
 * Social's schedule, run wherever LiferOS is open (not only in Workspace → Social): the person's posts go out at their
 * time from one window per person. Mounted once in App, like Mail's checks.
 */
export function SocialEverywhere(): null {
  const { me } = usePeople();
  useSocialPublisher(me.id, true);
  return null;
}
