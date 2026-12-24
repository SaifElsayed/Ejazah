// 006:T031 (B-FA; FR-759; SRS DEC-115, DEC-118; the owner's Q-10 (a), Q-14 (a) and his «موافق» on lane
// a's Q-a1, 2026-12-01): the programme panel's assessment, as `programmes.get` answers it
// (`assessmentKind`, `freeReturn`, `postponements`, `notHeld`; drawn only where the server answers a
// kind). Its kind; a free one's allowance, counted or returned (when and why); each party's one
// postponement; the «did not happen» request (who, when, the reason) and the other party's answer,
// an agreed one under «لم تتم (باتفاق الطرفين)» (`cancelled_by_agreement`, no new status). A free
// assessment offers exactly one correction, by its state: «إعادة الفرصة المجانية» while counted,
// «احتسابها مجددًا» while returned (`freeOffers.returnAllowance` / `.countAgain`, keyed, a reason,
// audited); a paid or a `none` one offers neither (the server answers NOT_FOUND there).
import { useState } from 'react';

import { Badge, Button, KeyValue } from '../../design/components';
import { useLocale, useT } from '../../i18n';
import { UserText } from '../../i18n/UserText';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { DecisionDialog } from '../gender/DecisionDialog';
import { type ProgrammeDetail, useFreeAllowanceActions } from './queries';
import { allowanceFailure, ASSESSMENT_KIND, FREE_RETURN_REASON } from './words';

type NotHeld = NonNullable<ProgrammeDetail['notHeld']>;
type Correction = 'return' | 'countAgain';

export function AssessmentSection({ programme }: { readonly programme: ProgrammeDetail }) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const actions = useFreeAllowanceActions();
  const [correcting, setCorrecting] = useState<Correction | null>(null);
  const kind = programme.assessmentKind;
  if (kind === undefined) return null;
  const at = (value: string) =>
    t('admin.common.dateTime', {
      date: dayMonthYear(value, locale, zone),
      time: timeOfDay(value, locale, zone),
    });
  const free = kind === 'free';
  const returned = programme.freeReturn ?? null;
  const studentPostponedAt = programme.postponements?.studentPostponedAt ?? null;
  const teacherPostponedAt = programme.postponements?.teacherPostponedAt ?? null;
  const postponed = [
    ...(studentPostponedAt === null
      ? []
      : [t('admin.programme.assessment.postponedByStudent', { date: at(studentPostponedAt) })]),
    ...(teacherPostponedAt === null
      ? []
      : [t('admin.programme.assessment.postponedByTeacher', { date: at(teacherPostponedAt) })]),
  ];
  const correction: Correction = returned === null ? 'return' : 'countAgain';
  const student = programme.student.displayName;

  return (
    <section className="section" aria-label={t('admin.programme.assessment.title')}>
      <h2 className="group-label">{t('admin.programme.assessment.title')}</h2>
      <KeyValue
        items={[
          { label: t('admin.programme.assessment.kindLabel'), value: t(ASSESSMENT_KIND[kind]) },
          // 006:T080 (SRS DEC-186): the fee taken off this package's offer, once it has one, or off a
          // later package's.
          ...(programme.feeFromEnrollmentId === undefined || programme.offer === null
            ? []
            : [
                {
                  label: t('admin.programme.assessment.carriedLabel'),
                  value: t('admin.programme.assessment.carried'),
                },
              ]),
          ...(programme.feeTakenByEnrollmentId === undefined
            ? []
            : [
                {
                  label: t('admin.programme.assessment.takenLabel'),
                  value: t('admin.programme.assessment.taken'),
                },
              ]),
          ...(free
            ? [
                {
                  label: t('admin.programme.assessment.allowanceLabel'),
                  value:
                    returned === null
                      ? t('admin.programme.assessment.allowanceCounted')
                      : t('admin.programme.assessment.allowanceReturned', {
                          date: at(returned.returnedAt),
                          reason: t(FREE_RETURN_REASON[returned.reason]),
                        }),
                },
              ]
            : []),
          {
            label: t('admin.programme.assessment.postponementsLabel'),
            value:
              postponed.length === 0 ? (
                t('admin.programme.assessment.notPostponed')
              ) : (
                <span className="stack">
                  {postponed.map((line) => (
                    <span key={line}>{line}</span>
                  ))}
                </span>
              ),
          },
        ]}
      />
      {programme.notHeld === undefined || programme.notHeld === null ? null : (
        <NotHeldRequest notHeld={programme.notHeld} at={at} />
      )}
      {free ? (
        <>
          <p className="text-callout">{t('admin.programme.assessment.correctExplain')}</p>
          <span className="row wrap gap-2">
            <Button
              label={t(`admin.programme.assessment.${correction}.action`)}
              icon={{ name: correction === 'return' ? 'rotate-ccw' : 'check' }}
              variant="secondary"
              onPress={() => setCorrecting(correction)}
            />
          </span>
        </>
      ) : null}
      {correcting === null ? null : (
        <DecisionDialog
          title={t(`admin.programme.assessment.${correcting}.title`, { student })}
          icon={correcting === 'return' ? 'rotate-ccw' : 'check'}
          tone="primary"
          effects={[
            t(`admin.programme.assessment.${correcting}.effect`),
            t('admin.programme.assessment.effects.programmeSame'),
          ]}
          reasonLabel={t(`admin.programme.assessment.${correcting}.reasonLabel`)}
          confirm={t(`admin.programme.assessment.${correcting}.confirm`)}
          run={(reason, _extra, key) =>
            correcting === 'return'
              ? actions.returnAllowance(programme.enrollmentId, reason, key)
              : actions.countAgain(programme.enrollmentId, reason, key)
          }
          failureOf={allowanceFailure}
          onClose={() => setCorrecting(null)}
        />
      )}
    </section>
  );
}

/** The «did not happen» request: who and when, its reason, and the other party's answer. */
function NotHeldRequest({
  notHeld,
  at,
}: {
  readonly notHeld: NotHeld;
  readonly at: (value: string) => string;
}) {
  const t = useT();
  const answer =
    notHeld.answer === null || notHeld.answeredAt === null
      ? t('admin.notHeld.noAnswer')
      : t(notHeld.answer === 'agreed' ? 'admin.notHeld.agreedAt' : 'admin.notHeld.refusedAt', {
          date: at(notHeld.answeredAt),
        });
  return (
    <div className="stack gap-1">
      <h3 className="group-label">{t('admin.programme.assessment.claimLabel')}</h3>
      {notHeld.answer === 'agreed' ? (
        <span className="self-start">
          <Badge label={t('admin.notHeld.agreedLabel')} tone="neutral" />
        </span>
      ) : null}
      <span className="text-callout">
        {t(notHeld.by === 'student' ? 'admin.notHeld.byStudent' : 'admin.notHeld.byTeacher')}
      </span>
      <span className="text-caption tone-muted">
        {t('admin.notHeld.claimedAt', { date: at(notHeld.claimedAt) })}
      </span>
      <KeyValue
        items={[
          {
            label: t('admin.notHeld.reasonLabel'),
            value: <UserText>{notHeld.reason}</UserText>,
          },
        ]}
      />
      <span className="text-callout">{answer}</span>
    </div>
  );
}
