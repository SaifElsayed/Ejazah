// T260: a consent's sentence with its two links, the Terms and the privacy policy, one running text
// that wraps as a paragraph does. The sentence is one template and each link sits where its
// placeholder is (R-MOBILE-8); each opens its page (T109, R3 T185).
import { InlineLink, Text } from '../../../../design/primitives';
import { isolate, type MessageKey, useT } from '../../../../i18n';
import { openPage } from '../../../../lib/navigate';

const TERMS_LINK = '\u0000';
const PRIVACY_LINK = '\u0001';
/** The marks as `translate` puts them in the sentence: each value between isolates (T109). */
const LINK_MARKS = new RegExp(`(${isolate(TERMS_LINK)}|${isolate(PRIVACY_LINK)})`);

export function TermsSentence({ sentence }: { readonly sentence: MessageKey }) {
  const t = useT();
  // The pieces alternate text and a link's mark, in the order the language puts them.
  const pieces = t(sentence, { terms: TERMS_LINK, privacy: PRIVACY_LINK }).split(LINK_MARKS);
  return (
    <Text>
      {pieces.map((piece, at) =>
        piece === isolate(TERMS_LINK) ? (
          <InlineLink
            key={at}
            label={t('onboarding.profile.termsLink')}
            onPress={() => openPage('/terms')}
          />
        ) : piece === isolate(PRIVACY_LINK) ? (
          <InlineLink
            key={at}
            label={t('onboarding.profile.privacyLink')}
            onPress={() => openPage('/privacy')}
          />
        ) : (
          piece
        ),
      )}
    </Text>
  );
}
