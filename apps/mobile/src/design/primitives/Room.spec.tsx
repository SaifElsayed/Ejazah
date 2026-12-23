// 002:T231: the room's pieces of the new look (app.js:103-117, tpl.html `.cr-*`): the captioned
// round call button in its four states with its dot, the stage's state hero, the dark notice at
// the stage's foot with its link, and the tag on a shared screen; both directions, both schemes.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, styleOf } from './__tests__/harness';
import { CallButton, RoomNotice, RoomStateHero, StageTag } from './index';

type Rendered = Parameters<typeof nodesOf>[0];

/** The circle of a call button: the node at the call size drawn round. */
function circleOf(rendered: Rendered) {
  return nodesOf(rendered).find(
    (node) =>
      styleOf(node)['width'] === tokens.size.call &&
      styleOf(node)['borderRadius'] === tokens.radius.full,
  );
}

describe('CallButton (crBtn)', () => {
  it('is a labelled round button with its caption under it', async () => {
    const press = jest.fn();
    await inBothDirections(
      () => <CallButton icon="mic" label="الميكروفون" onPress={press} />,
      async (rendered) => {
        const button = screen.getByRole('button', { name: 'الميكروفون' });
        expect(styleOf(circleOf(rendered) ?? { props: {} })['backgroundColor']).toBe(
          colour('light', 'surface-strong'),
        );
        const caption = screen.getByText('الميكروفون');
        expect(styleOf(caption)).toMatchObject({
          fontSize: tokens.text.micro.size,
          color: colour('light', 'text-muted'),
        });
        await fireEvent.press(button);
      },
    );
    expect(press).toHaveBeenCalledTimes(2);
  });

  it('inverts when off, turns green when on and red to leave, in both schemes', async () => {
    const cases = [
      ['off', 'text'],
      ['on', 'primary'],
      ['end', 'danger'],
    ] as const;
    for (const scheme of ['light', 'dark'] as const) {
      for (const [state, fill] of cases) {
        await inBothDirections(
          () => <CallButton icon="mic-off" label="مكتوم" state={state} onPress={() => undefined} />,
          (rendered) => {
            expect(styleOf(circleOf(rendered) ?? { props: {} })['backgroundColor']).toBe(
              colour(scheme, fill),
            );
          },
          scheme,
        );
      }
    }
  });

  it('marks something new with a dot at the circle’s top end', async () => {
    await inBothDirections(
      () => <CallButton icon="message-square" label="المحادثة" dot onPress={() => undefined} />,
      (rendered) => {
        const dot = nodesOf(rendered).find(
          (node) =>
            styleOf(node)['width'] === tokens.size.dot &&
            styleOf(node)['backgroundColor'] === colour('light', 'unread'),
        );
        expect(styleOf(dot ?? { props: {} })).toMatchObject({ position: 'absolute' });
        expect(styleOf(dot ?? { props: {} })['end']).toBeDefined();
      },
    );
  });
});

describe('RoomStateHero (cr-me)', () => {
  it('draws the round tinted icon, the title, the muted line and a primary button', async () => {
    const retry = jest.fn();
    for (const scheme of ['light', 'dark'] as const) {
      await inBothDirections(
        () => (
          <RoomStateHero
            icon="wifi-off"
            title="تعذّر الاتصال بالحلقة من هذا الجهاز"
            line="تأكد من اتصالك بالإنترنت، ثم حاول مرة أخرى."
            action={{ label: 'إعادة المحاولة', onPress: retry }}
          />
        ),
        async (rendered) => {
          const big = nodesOf(rendered).find(
            (node) =>
              styleOf(node)['width'] === tokens.media['2xl'] &&
              styleOf(node)['borderRadius'] === tokens.radius.full,
          );
          expect(styleOf(big ?? { props: {} })['backgroundColor']).toBe(
            colour(scheme, 'primary-subtle'),
          );
          expect(styleOf(screen.getByText('تعذّر الاتصال بالحلقة من هذا الجهاز'))).toMatchObject({
            fontSize: tokens.text['title-3'].size,
            textAlign: 'center',
          });
          expect(
            styleOf(screen.getByText('تأكد من اتصالك بالإنترنت، ثم حاول مرة أخرى.')),
          ).toMatchObject({ color: colour(scheme, 'text-muted'), textAlign: 'center' });
          await fireEvent.press(screen.getByRole('button', { name: 'إعادة المحاولة' }));
        },
        scheme,
      );
    }
    expect(retry).toHaveBeenCalledTimes(4);
  });
});

describe('RoomNotice (cr-nt)', () => {
  it('is a dark status at the stage’s foot, its link at the end', async () => {
    const open = jest.fn();
    for (const scheme of ['light', 'dark'] as const) {
      await inBothDirections(
        () => (
          <RoomNotice
            icon="video-off"
            text="لم يُسمح للتطبيق باستخدام الكاميرا"
            action={{ label: 'فتح الإعدادات', onPress: open }}
          />
        ),
        async (rendered) => {
          const box = nodesOf(rendered).find(
            (node) => styleOf(node)['backgroundColor'] === colour(scheme, 'showcase-ink'),
          );
          expect(styleOf(box ?? { props: {} })).toMatchObject({
            position: 'absolute',
            bottom: tokens.space['3'],
            start: tokens.space['3'],
            end: tokens.space['3'],
            flexDirection: 'row',
          });
          expect(box?.props['accessibilityLiveRegion']).toBe('polite');
          expect(styleOf(screen.getByText('لم يُسمح للتطبيق باستخدام الكاميرا'))['color']).toBe(
            colour(scheme, 'on-showcase-ink'),
          );
          const link = screen.getByRole('button', { name: 'فتح الإعدادات' });
          expect(styleOf(link)['marginStart']).toBe('auto');
          await fireEvent.press(link);
        },
        scheme,
      );
    }
    expect(open).toHaveBeenCalledTimes(4);
  });
});

describe('StageTag (cr-tag)', () => {
  it('is a pill over the shared screen at its top start, with the share icon', async () => {
    await inBothDirections(
      () => <StageTag label="الشيخ يشارك شاشته" />,
      (rendered) => {
        const pill = nodesOf(rendered).find(
          (node) => styleOf(node)['backgroundColor'] === colour('light', 'media-overlay'),
        );
        expect(styleOf(pill ?? { props: {} })).toMatchObject({
          position: 'absolute',
          top: tokens.space['3'],
          start: tokens.space['3'],
          borderRadius: tokens.radius.full,
        });
        expect(styleOf(screen.getByText('الشيخ يشارك شاشته'))).toMatchObject({
          fontSize: tokens.text.caption.size,
          color: colour('light', 'on-primary'),
        });
        expect(nodesOf(rendered).some((node) => node.type === 'RNSVGSvgView')).toBe(true);
      },
    );
  });
});
