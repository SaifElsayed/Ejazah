// 002:T285 (SRS DEC-190; FR-135 as amended; frame 4 of the owner's picture, 2026-12-24): the open device is
// asked before a sign-in on another takes its account. A sheet over whatever is open, a lesson's room
// included, says another device is signing in, what allowing it does here, and what happens with no
// answer: the other device goes in at the end of the countdown, or, in a lesson, nobody does.
//
// It closes by an answer or when the request ends, never by a touch outside, a pull or Android's back:
// closing it would say nothing, and the other device would then go in. The question is
// `auth.signInRequest.pending`, read when the app opens or returns to the front, on the channel's
// `signInRequest` and on its (re)start (lib/live-channel.ts), so it leaves here too once another open
// device answered or the other phone cancelled. No push is ever sent for it.
import type { SignInRequest as Asked } from '@ijazah/contracts';
import { addSeconds } from '@ijazah/time';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useApi } from '../../../../lib/api';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { SIGN_IN_REQUEST_QUERY_KEY } from '../../../../lib/live-channel';
import { useSecondsLeft } from '../../../../lib/seconds-left';

/** Holds the time's place in the sentence. */
const TIME = '\u0000';

export function SignInRequest() {
  const { client } = useApi();
  const { data, dataUpdatedAt } = useQuery({
    queryKey: SIGN_IN_REQUEST_QUERY_KEY,
    queryFn: () => client.api.auth.signInRequest.pending.query({}),
  });
  const request = data?.request ?? null;
  if (request === null) return null;
  // The end by this phone's own clock, from when the answer came.
  const until = addSeconds(new Date(dataUpdatedAt), request.secondsLeft);
  return <Question key={request.requestId} request={request} until={until} />;
}

function Question({ request, until }: { readonly request: Asked; readonly until: string }) {
  const t = useT();
  const { client } = useApi();
  const left = useSecondsLeft(until);
  const [answering, setAnswering] = useState<'allow' | 'refuse' | null>(null);
  const [answered, setAnswered] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  if (answered || left === 0) return null;

  async function answer(allow: boolean): Promise<void> {
    setFailure(null);
    setAnswering(allow ? 'allow' : 'refuse');
    try {
      // One that no longer counts closes the same: the request is over.
      await client.api.auth.signInRequest.answer.mutate({ requestId: request.requestId, allow });
      setAnswered(true);
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
      setAnswering(null);
    }
  }

  // The words around the time, which alone is strong.
  const [before = '', after = ''] = t('account.signInRequest.unanswered', { time: TIME }).split(
    TIME,
  );
  return (
    <Sheet open onClose={null} title={t('account.signInRequest.title')}>
      <Text tone="muted">{t('account.signInRequest.lede')}</Text>
      {request.inLesson ? (
        <Text tone="muted">{t('account.signInRequest.inLesson')}</Text>
      ) : (
        <Text tone="muted">
          {before}
          <Text weight="bold">{t('account.signInRequest.seconds', { count: left })}</Text>
          {after}
        </Text>
      )}
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
      <View style={{ gap: tokens.space['2'] }}>
        <Button
          label={t('account.signInRequest.allow')}
          layout="block"
          loading={answering === 'allow'}
          disabled={answering !== null}
          onPress={() => void answer(true)}
        />
        <Button
          label={t('account.signInRequest.refuse')}
          variant="secondary"
          layout="block"
          loading={answering === 'refuse'}
          disabled={answering !== null}
          onPress={() => void answer(false)}
        />
      </View>
    </Sheet>
  );
}
