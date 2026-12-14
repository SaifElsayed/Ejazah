// 004:T093 (SRS DEC-144; FR-517; Q-C2 (a), the owner's answers to lane C): the audio route under the
// room's «⋯»: the outputs the phone offers while the audio session runs (`lib/livekit.ts`), read when
// the room is joined and again whenever «⋯» opens (a headset may come or go), each with its label;
// an output without one is not offered. A failed read or choice leaves the route as the system set it.
import { useCallback, useEffect, useState } from 'react';

import type { MessageKey } from '../../../i18n';
import { audioOutputs, selectAudioOutput } from '../../../lib/livekit';

const OUTPUT_LABEL: Readonly<Record<string, MessageKey>> = {
  speaker: 'session.room.audioRoute.speaker',
  earpiece: 'session.room.audioRoute.earpiece',
  headset: 'session.room.audioRoute.headset',
  bluetooth: 'session.room.audioRoute.bluetooth',
  default: 'session.room.audioRoute.default',
  force_speaker: 'session.room.audioRoute.force_speaker',
};

export interface AudioOutput {
  readonly id: string;
  readonly label: MessageKey;
}

/** The outputs offered, with their labels, in the order the SDK lists them. */
export function labelledOutputs(ids: readonly string[]): readonly AudioOutput[] {
  return ids.flatMap((id) => {
    const label = OUTPUT_LABEL[id];
    return label === undefined ? [] : [{ id, label }];
  });
}

export interface AudioRoute {
  readonly outputs: readonly AudioOutput[];
  /** Reads the outputs again. */
  readonly read: () => void;
  readonly select: (id: string) => void;
}

/** The audio route while `joined`; nothing is read before. */
export function useAudioRoute(joined: boolean): AudioRoute {
  const [outputs, setOutputs] = useState<readonly AudioOutput[]>([]);
  const read = useCallback(() => {
    if (!joined) return;
    audioOutputs().then(
      (ids) => setOutputs(labelledOutputs(ids)),
      () => setOutputs([]),
    );
  }, [joined]);
  useEffect(read, [read]);
  const select = useCallback((id: string) => {
    selectAudioOutput(id).catch(() => undefined);
  }, []);
  return { outputs, read, select };
}
