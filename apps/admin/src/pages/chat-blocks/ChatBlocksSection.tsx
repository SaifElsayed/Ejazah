// R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended; FR-518; the task's «The administrator»; the
// owner's Q-E8 of 2026-12-14): the chat blocks on a user's record (those the user placed and those
// placed on the user) and on an enrollment's, as `chatBlocks.ofUser` / `.ofEnrollment` answer them,
// newest first, the next page on the administrator's press.
// - What it is, first: what a block stops and what it does not, and that a lift is audited.
// - Each block: who blocked whom (on a user's record, whether the user placed or received it, with
//   its enrollment's link; on an enrollment's, its two parties by name or stand-in), when, standing
//   or lifted, and a lift by whom and when, in the panel's zone. The lift's reason is the audit
//   entry's (`chat_block.lifted`), which the record names; the read does not carry it.
// - A standing block alone offers «إلغاء الحظر»: a dialog saying what it does, with a mandatory
//   reason, sending the block and the reason only (`chatBlocks.lift` is not keyed and its input is
//   strict), the refusal said in place; after it the blocks are read again. A hidden button is never
//   the enforcement: the server answers a block already lifted as it stands.
import type { MonitorParty } from '@ijazah/contracts/admin';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import {
  Badge,
  Banner,
  Button,
  Dialog,
  Field,
  Icon,
  IconTile,
  Input,
  Panel,
  Skeleton,
  TextLink,
} from '../../design/components';
import { type MessageKey, useLocale, useT } from '../../i18n';
import { useAdmin } from '../../lib/admin-context';
import { errorCodeOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { partyLabel } from '../_shared';
import { type ChatBlock, useChatBlocks, useRereadChatBlocks } from './queries';

export type ChatBlocksSectionProps =
  | { readonly kind: 'user'; readonly userId: string }
  | {
      readonly kind: 'enrollment';
      readonly enrollmentId: string;
      readonly student: MonitorParty;
      readonly teacher: MonitorParty;
    };

const LEDE: Readonly<Record<ChatBlocksSectionProps['kind'], MessageKey>> = {
  user: 'admin.chatBlocks.userLede',
  enrollment: 'admin.chatBlocks.enrollmentLede',
};

export function ChatBlocksSection(props: ChatBlocksSectionProps) {
  const t = useT();
  const read = useChatBlocks(
    props.kind === 'user'
      ? { kind: 'user', userId: props.userId }
      : { kind: 'enrollment', enrollmentId: props.enrollmentId },
  );
  const [lifting, setLifting] = useState<ChatBlock | null>(null);
  const title = t('admin.chatBlocks.title');

  let body;
  if (read.data !== undefined) {
    const blocks = read.data.pages.flatMap((page) => page.blocks);
    body =
      blocks.length === 0 ? (
        <p className="text-callout tone-muted">{t('admin.chatBlocks.empty')}</p>
      ) : (
        <ul className="stack gap-4">
          {blocks.map((block) => (
            <BlockRow
              key={block.blockId}
              block={block}
              who={props}
              onLift={() => setLifting(block)}
            />
          ))}
        </ul>
      );
  } else if (read.isError) {
    const failure = errorMessageKey(read.error, 'admin.common.loadError.text');
    body = (
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t(failure.key, failure.values)}
      </Banner>
    );
  } else {
    body = <Skeleton shape="block" />;
  }

  return (
    <>
      <Panel
        header={<strong className="text-title-3">{title}</strong>}
        {...(read.hasNextPage
          ? {
              actions: (
                <Button
                  label={t('admin.chatBlocks.more')}
                  variant="secondary"
                  loading={read.isFetchingNextPage}
                  onPress={() => void read.fetchNextPage()}
                />
              ),
            }
          : {})}
      >
        <section className="section" aria-label={title}>
          <p className="text-callout">{t(LEDE[props.kind])}</p>
          {body}
        </section>
      </Panel>
      {lifting === null ? null : <LiftDialog block={lifting} onClose={() => setLifting(null)} />}
    </>
  );
}

/** Who blocked whom: the user's side on a user's record, the parties by name on an enrollment's. */
function whoLine(
  block: ChatBlock,
  who: ChatBlocksSectionProps,
  t: ReturnType<typeof useT>,
): string {
  if (who.kind === 'user') {
    return t(
      block.blockerUserId === who.userId ? 'admin.chatBlocks.made' : 'admin.chatBlocks.received',
    );
  }
  const name = (userId: string) =>
    userId === who.teacher.userId
      ? partyLabel(who.teacher, 'teacher', t)
      : partyLabel(who.student, 'student', t);
  return t('admin.chatBlocks.between', {
    blocker: name(block.blockerUserId),
    blocked: name(block.blockedUserId),
  });
}

function BlockRow({
  block,
  who,
  onLift,
}: {
  readonly block: ChatBlock;
  readonly who: ChatBlocksSectionProps;
  readonly onLift: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const navigate = useNavigate();
  const zone = panelTimeZone();
  const at = (key: MessageKey, instant: string) =>
    t(key, {
      date: dayMonthYear(instant, locale, zone),
      time: timeOfDay(instant, locale, zone),
    });
  const standing = block.liftedAt === undefined;
  const href = `/sessions?enrollment=${block.enrollmentId}`;
  return (
    <li className="stack gap-1 text-callout">
      <span className="row wrap gap-2">
        <strong>{whoLine(block, who, t)}</strong>
        <Badge
          label={t(
            standing ? 'admin.chatBlocks.status.standing' : 'admin.chatBlocks.status.lifted',
          )}
          tone={standing ? 'warning' : 'neutral'}
        />
      </span>
      <span className="tone-muted">{at('admin.chatBlocks.blockedAt', block.blockedAt)}</span>
      {block.liftedAt === undefined ? null : (
        <span>
          {at(
            block.liftedBy === 'admin'
              ? 'admin.chatBlocks.liftedByAdmin'
              : 'admin.chatBlocks.liftedByBlocker',
            block.liftedAt,
          )}
        </span>
      )}
      {who.kind === 'user' || standing ? (
        <span className="row wrap gap-2">
          {who.kind === 'user' ? (
            <TextLink
              label={t('admin.chatBlocks.openEnrollment')}
              href={href}
              onPress={() => void navigate(href)}
            />
          ) : null}
          {standing ? (
            <Button
              label={t('admin.chatBlocks.lift.action')}
              variant="secondary"
              onPress={onLift}
            />
          ) : null}
        </span>
      ) : null}
    </li>
  );
}

/** A refused lift's words: a block that is no longer there in its own, anything else as the panel says it. */
function liftFailure(error: unknown): ErrorMessage {
  return errorCodeOf(error) === 'NOT_FOUND'
    ? { key: 'admin.chatBlocks.lift.notFound' }
    : errorMessageKey(error, 'admin.dialogs.submitError');
}

/** «إلغاء الحظر»: what it does, the mandatory reason, the refusal in place. */
function LiftDialog({
  block,
  onClose,
}: {
  readonly block: ChatBlock;
  readonly onClose: () => void;
}) {
  const t = useT();
  const { client } = useAdmin();
  const reread = useRereadChatBlocks();
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const send = useMutation({
    mutationFn: (trimmed: string) =>
      client.api.chatBlocks.lift.mutate({ blockId: block.blockId, reason: trimmed }),
  });
  const trimmed = reason.trim();
  return (
    <Dialog
      open
      title={t('admin.chatBlocks.lift.title')}
      leading={<IconTile icon={{ name: 'rotate-ccw' }} tone="primary" />}
      note={t('admin.dialogs.confirm.common.footer')}
      actions={[
        {
          label: t('admin.dialogs.confirm.common.cancel'),
          variant: 'secondary',
          disabled: send.isPending,
          onPress: onClose,
        },
        {
          label: t('admin.chatBlocks.lift.confirm'),
          disabled: trimmed === '',
          loading: send.isPending,
          onPress: () => {
            if (trimmed === '') return;
            setFailure(undefined);
            send.mutate(trimmed, {
              onSuccess: () => {
                void reread();
                onClose();
              },
              onError: (error) => setFailure(liftFailure(error)),
            });
          },
        },
      ]}
    >
      <section className="section">
        <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
        <p className="row row--top gap-2 text-callout">
          <Icon name="info" size="sm" />
          <span>{t('admin.chatBlocks.lift.effect')}</span>
        </p>
      </section>
      <Field label={t('admin.chatBlocks.lift.reasonLabel')}>
        <Input
          value={reason}
          onChangeText={setReason}
          multiline
          placeholder={t('admin.dialogs.confirm.common.reasonPlaceholder')}
        />
      </Field>
      {failure === undefined ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </Dialog>
  );
}
