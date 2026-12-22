// T041 and T042 of specs/004-sessions: the free-text reason a participant writes, the same for a
// cancellation request, a dispute and a complaint of the teacher's absence (the notes under T041
// and T042, Q4: no preset reasons). The send waits for a reason the procedures take
// (`reason.ts`); the screen that holds the form sends it and says its failure.
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Field, Input, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { participantReasonOf, reasonTooLong } from '../reason';

export interface ReasonFormWords {
  readonly label: string;
  readonly hint: string;
  readonly send: string;
  readonly back: string;
  readonly tooLong: string;
  /** 002:T239: what the empty field suggests (`zRs`). */
  readonly placeholder?: string;
}

export function ReasonForm({
  words,
  busy,
  failure,
  onSend,
  onBack,
  stacked = false,
}: {
  readonly words: ReasonFormWords;
  readonly busy: boolean;
  /** The failure of the last send, in the screen's words. */
  readonly failure: string | undefined;
  readonly onSend: (text: string) => void;
  readonly onBack: () => void;
  /** 002:T239: the two buttons one over the other, as a sheet draws them. */
  readonly stacked?: boolean;
}) {
  const [text, setText] = useState('');
  return (
    <View style={{ gap: tokens.space['3'] }}>
      <Field
        label={words.label}
        hint={words.hint}
        {...(reasonTooLong(text) ? { error: words.tooLong } : {})}
      >
        <Input
          value={text}
          onChangeText={setText}
          multiline
          {...(words.placeholder === undefined ? {} : { placeholder: words.placeholder })}
        />
      </Field>
      {failure === undefined ? null : <Text tone="danger">{failure}</Text>}
      <View style={{ flexDirection: stacked ? 'column' : 'row', gap: tokens.space['2'] }}>
        <Button
          label={words.send}
          layout={stacked ? 'block' : 'grow'}
          loading={busy}
          disabled={participantReasonOf(text) === undefined}
          onPress={() => onSend(text)}
        />
        <Button
          label={words.back}
          variant="ghost"
          layout={stacked ? 'block' : 'grow'}
          onPress={onBack}
        />
      </View>
    </View>
  );
}

/**
 * 002:T239 (`zRs`, app.js:156): the reason in its own sheet, its title the act's; the sheet closes on
 * its back button, and by the caller once the reason went through.
 */
export function ReasonSheet({
  title,
  ...form
}: { readonly title: string } & Omit<Parameters<typeof ReasonForm>[0], 'stacked'>) {
  return (
    <Sheet open onClose={form.onBack} title={title}>
      <ReasonForm {...form} stacked />
    </Sheet>
  );
}
