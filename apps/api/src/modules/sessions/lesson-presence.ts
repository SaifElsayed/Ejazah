// 002:T285 (SRS DEC-190; FR-135 as amended; the owner, 2026-12-24: «عشان محدش يطلعه»): whether a person
// is in a lesson's room now, so that a sign-in elsewhere nobody answered takes no one out of one.
// Identity asks it through a port `main.ts` binds, as it imports no module.
//
// In a lesson: a scheduled session of the person's, on either side, from the instant its room may be
// joined (`early_join_lead_minutes` before the start) to its end, when the room closes, and connected
// to it by the recorded events (`inRoomOf`, R-304: a `joined` with no `left` of its connection and no
// `room_ended` since). A hint from what the video provider reported, as `counterpartyInRoom` is: an
// event still on its way is not known yet, and one that never comes counts until the session's end at
// the latest. No lock and no write.
import { addMinutes } from '@ijazah/time';
import { z } from 'zod';

import type { Database } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { inRoomOf, openRoomSessionsOf } from './participant-events.repository.js';

/** Minutes before a session's start its join opens (FR-431; `sessions.service.ts` reads it too). */
const LEAD_SETTING = 'early_join_lead_minutes';

/** Whether `userId` is in a lesson's room now. */
export type LessonPresence = (userId: string) => Promise<boolean>;

export interface LessonPresenceDependencies {
  readonly database: Pick<Database, 'session' | 'sessionParticipantEvent'>;
  readonly settings: SettingsReader;
  readonly now?: () => Date;
}

export function createLessonPresence({
  database,
  settings,
  now = () => new Date(),
}: LessonPresenceDependencies): LessonPresence {
  return async (userId) => {
    const lead = await settings.read(LEAD_SETTING, z.int().nonnegative());
    const at = now();
    const sessions = await openRoomSessionsOf(database, userId, {
      now: at,
      startedBy: new Date(addMinutes(at, lead)),
    });
    for (const sessionId of sessions) {
      if (await inRoomOf(database, sessionId, userId)) return true;
    }
    return false;
  };
}
