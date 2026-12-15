// 006:T065: the frame of each of the pricing page's parts: its name with its «i» (what the part is and
// what its acts change, `admin.pricing.explain.*`), then its read's states: the failure with a retry,
// the skeleton, or what the part draws of the answer.
import { Banner, Button, InfoButton, Skeleton } from '../../design/components';
import type { Content } from '../../design/components/types';
import { useT } from '../../i18n';
import { errorMessageKey } from '../../lib/error-message';

export type PricingPart = 'countries' | 'rates' | 'discounts';

/** An «i» beside a heading, in the panel's one wording of its button. */
export function Explain({ title, text }: { readonly title: string; readonly text: string }) {
  const t = useT();
  return (
    <InfoButton
      hint={t('admin.settings.explainButton.hint')}
      accessibilityLabel={t('admin.settings.explainButton.a11y', { setting: title })}
      title={title}
      text={text}
      closeLabel={t('admin.settings.explainButton.close')}
    />
  );
}

export function PartSection<TAnswer>({
  part,
  read,
  action,
  children,
}: {
  readonly part: PricingPart;
  readonly read: {
    readonly data: TAnswer | undefined;
    readonly isError: boolean;
    readonly error: unknown;
    readonly refetch: () => unknown;
  };
  readonly action?: Content;
  readonly children: (answer: TAnswer) => Content;
}) {
  const t = useT();
  const title = t(`admin.pricing.parts.${part}`);
  const failure = errorMessageKey(read.error, 'admin.common.loadError.text');
  return (
    <section className="section" aria-label={title}>
      <div className="section__header">
        <span className="row gap-2">
          <h2 className="group-label">{title}</h2>
          <Explain title={title} text={t(`admin.pricing.explain.${part}`)} />
        </span>
        {action}
      </div>
      {read.data !== undefined ? (
        children(read.data)
      ) : read.isError ? (
        <div className="stack gap-4">
          <Banner icon={{ name: 'alert-circle' }} tone="danger">
            <span className="stack gap-1">
              <strong>{t('admin.common.loadError.title', { page: title })}</strong>
              <span>{t(failure.key, failure.values)}</span>
            </span>
          </Banner>
          <div className="row">
            <Button
              label={t('admin.common.action.retry')}
              variant="secondary"
              onPress={() => void read.refetch()}
            />
          </div>
        </div>
      ) : (
        <Skeleton shape="block" />
      )}
    </section>
  );
}
