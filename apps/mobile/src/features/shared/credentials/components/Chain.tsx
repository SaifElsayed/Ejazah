// T059 (FR-ISNAD-1, FR-ISNAD-5, ADR 0017 D1): a credential's chain of transmission, read-only, as an
// administrator transcribed it from the ijazah: origin first, one generation per line holding one or
// more names, and the holder last.
// 003:T136 (50ي, 50ب8; frame «السند»): the «السند» page's chain, shared by the student's teacher page,
// the teacher's ijazah request and the teacher's own ijazahs. The riwaya and its tariq first (when
// given), then the generations numbered from the origin (the Prophet ﷺ), the holder's line last in
// the accent tone with its note, the middle folded under «عرض {n} جيلًا آخر» until pressed, then the
// one the ijazah is granted to (the request's), unnumbered.
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';

/** The lines shown before the fold, from the origin (the frame «السند»). */
const SHOWN_FIRST = 6;
/** The lines shown after the fold, the holder's among them. */
const SHOWN_LAST = 4;

export interface ChainGeneration {
  readonly position: number;
  readonly names: readonly string[];
}

interface Line {
  readonly key: string;
  readonly number?: number;
  readonly text: string;
  readonly note?: string;
  readonly tone: 'default' | 'holder' | 'recipient';
}

export function Chain({
  generations,
  holder,
  holderNote,
  riwaya,
  recipient,
}: {
  readonly generations: readonly ChainGeneration[];
  /** The ijazah's holder, the chain's last link, in the accent tone. */
  readonly holder?: string;
  /** Under the holder's name (the request's «أنت · يُضاف اسمك عند إصدار الإجازة»). */
  readonly holderNote?: string;
  /** The riwaya and its tariq, drawn first. */
  readonly riwaya?: string;
  /** The one the ijazah is granted to, after the holder, with its note. */
  readonly recipient?: { readonly name: string; readonly note: string };
}) {
  const t = useT();
  const [unfolded, setUnfolded] = useState(false);
  const lines: Line[] = generations.map((generation, index) => ({
    key: `g${String(generation.position)}`,
    number: index + 1,
    text: generation.names.join(t('teacher.credentials.chainNamesSeparator')),
    tone: 'default',
  }));
  if (holder !== undefined) {
    lines.push({
      key: 'holder',
      number: lines.length + 1,
      text: holder,
      ...(holderNote === undefined ? {} : { note: holderNote }),
      tone: 'holder',
    });
  }
  const folds = !unfolded && lines.length > SHOWN_FIRST + SHOWN_LAST + 1;
  const first = folds ? lines.slice(0, SHOWN_FIRST) : lines;
  const last = folds ? lines.slice(-SHOWN_LAST) : [];
  const folded = lines.length - first.length - last.length;
  return (
    <View style={{ gap: tokens.space['3'] }}>
      {riwaya === undefined ? null : (
        <Card>
          <Text variant="caption" tone="muted">
            {t('teacher.credentials.chainRiwaya')}
          </Text>
          <Text weight="bold">{riwaya}</Text>
        </Card>
      )}
      <View
        accessibilityLabel={t('teacher.credentials.a11y.chain')}
        style={{ gap: tokens.space['2'] }}
      >
        {first.map((line) => (
          <ChainLine key={line.key} line={line} />
        ))}
        {folds ? (
          <View style={{ alignItems: 'flex-start' }}>
            <Button
              label={t('teacher.credentials.chainShowMore', { count: folded })}
              variant="ghost"
              icon={{ name: 'chevron-down' }}
              onPress={() => setUnfolded(true)}
            />
          </View>
        ) : null}
        {last.map((line) => (
          <ChainLine key={line.key} line={line} />
        ))}
        {recipient === undefined ? null : (
          <ChainLine
            line={{
              key: 'recipient',
              text: recipient.name,
              note: recipient.note,
              tone: 'recipient',
            }}
          />
        )}
      </View>
    </View>
  );
}

/** One generation: its number, then its names; the holder's in the accent tone. */
function ChainLine({ line }: { readonly line: Line }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: tokens.space['3'] }}>
      <View style={{ minWidth: tokens.space['6'] }}>
        {line.number === undefined ? null : (
          <Text variant="caption" tone="subtle">
            {String(line.number)}
          </Text>
        )}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: tokens.space['1'] }}>
        <Text
          variant="callout"
          tone={line.tone === 'holder' ? 'accent' : 'default'}
          weight={line.tone === 'default' ? 'regular' : 'bold'}
        >
          {line.text}
        </Text>
        {line.note === undefined ? null : (
          <Text variant="caption" tone="muted">
            {line.note}
          </Text>
        )}
      </View>
    </View>
  );
}
