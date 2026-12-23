// T058 (FR-VERIFY-1, FR-VERIFY-2, FR-150): the first step, and the qualification in the person's
// words (1 to QUALIFICATION_MAX_LENGTH characters, the contract's bound). «التالي» waits for both.
// 002:T209 (FR-150 as amended, SRS DEC-131; frame «طلب الانضمام: المسارات»): the step asks «ما
// المسارات التي تدرّسها؟», مسار الإجازة and مسار الحفظ as two check rows, one or both, in place of
// the admin's subjects. The route and the name stay (`/(teacher)/application/subjects`).
// 002:T243 (te4): the title is the bar's (`StepsHeader`), said once.
import { QUALIFICATION_MAX_LENGTH, type PackageTrack } from '@ijazah/contracts';
import { View } from 'react-native';

import {
  ActionBar,
  Button,
  CheckRow,
  Field,
  Input,
  List,
  Text,
} from '../../../../design/primitives';
import { type MessageKey, useT } from '../../../../i18n';
import { openPage } from '../../../../lib/navigate';
import { StackScreen } from '../../../shared/screen';
import { StepsHeader } from '../components/StepsHeader';
import { TRACKS, updateApplication, useApplicationDraft } from '../draft';

const TRACK: Readonly<Record<PackageTrack, { label: MessageKey; hint: MessageKey }>> = {
  ijazah_track: {
    label: 'teacher.application.tracks.ijazahTrack',
    hint: 'teacher.application.tracks.ijazahTrackHint',
  },
  recitation: {
    label: 'teacher.application.tracks.recitation',
    hint: 'teacher.application.tracks.recitationHint',
  },
};

export function ApplySubjects() {
  const t = useT();
  const draft = useApplicationDraft();
  const qualification = draft.qualification.trim();
  const tooLong = qualification.length > QUALIFICATION_MAX_LENGTH;
  const ready = draft.tracks.length > 0 && qualification.length > 0 && !tooLong;

  function toggle(track: PackageTrack, on: boolean): void {
    updateApplication({
      tracks: TRACKS.filter((each) => (each === track ? on : draft.tracks.includes(each))),
    });
  }

  return (
    <StackScreen
      header={<StepsHeader current={0} />}
      footer={
        <ActionBar>
          <Button
            label={t('teacher.application.tracks.next')}
            layout="block"
            disabled={!ready}
            onPress={() => openPage('/(teacher)/application/documents')}
          />
        </ActionBar>
      }
    >
      <Field
        label={t('teacher.application.tracks.label')}
        hint={t('teacher.application.tracks.hint')}
      >
        <List>
          {TRACKS.map((track) => (
            <CheckRow
              key={track}
              checked={draft.tracks.includes(track)}
              onChange={(on) => toggle(track, on)}
              label={
                <View>
                  <Text weight="medium">{t(TRACK[track].label)}</Text>
                  <Text variant="caption" tone="muted">
                    {t(TRACK[track].hint)}
                  </Text>
                </View>
              }
            />
          ))}
        </List>
      </Field>
      <Field
        label={t('teacher.application.tracks.qualificationLabel')}
        {...(tooLong
          ? { error: t('teacher.profile.qualificationTooLong', { max: QUALIFICATION_MAX_LENGTH }) }
          : { hint: t('teacher.application.tracks.qualificationHint') })}
      >
        <Input
          value={draft.qualification}
          onChangeText={(value) => updateApplication({ qualification: value })}
          multiline
        />
      </Field>
    </StackScreen>
  );
}
