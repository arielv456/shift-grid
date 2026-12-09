// A shift document as the rules engine reads it, with its post's required qualifications: the
// member's screens and the admin's build it from the posts they already hold.
import { engineShift, type Post, type Shift, type ShiftDoc } from '@shift-grid/rules';
import type { Item } from './useFirestore.ts';

export function shiftFor(item: Item<ShiftDoc>, posts: Item<Post>[]): Shift {
  const post = posts.find((entry) => entry.id === item.data.postId);
  return engineShift(item.id, item.data, post?.data.requiredQualificationIds ?? []);
}
