// T032: the form primitives (R-MOBILE-4/5/6): Field, Input, InputGroup, Otp, Upload and FileRow,
// in both directions; the code cells read left to right in either. T198 (ADR 0030 D1): the code
// boxes' medium grey 1.5 edge and the active box's green 2; a focused field has one green border,
// nothing around it; every field types in the loaded face (design/fonts.ts), as Text draws.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import { fontFamily } from '../fonts';
import { tokens } from '../tokens';
import { colour, inBothDirections, nodesOf, renderIn, styleOf } from './__tests__/harness';
import { Field, FileRow, Input, InputGroup, Otp, Stepper, Upload } from './index';

describe('Field', () => {
  it('labels its control, with the hint, or the error in the danger colour', async () => {
    await inBothDirections(
      () => (
        <>
          <Field label="البريد الإلكتروني" hint="نرسل إليه رمزًا">
            <Input value="" onChangeText={() => undefined} />
          </Field>
          <Field label="كلمة المرور" error="كلمة المرور قصيرة">
            <Input value="" onChangeText={() => undefined} error secure />
          </Field>
        </>
      ),
      () => {
        expect(styleOf(screen.getByText('البريد الإلكتروني'))['fontSize']).toBe(
          tokens.text.callout.size,
        );
        expect(styleOf(screen.getByText('نرسل إليه رمزًا'))['color']).toBe(
          colour('light', 'text-muted'),
        );
        expect(styleOf(screen.getByText('كلمة المرور قصيرة'))['color']).toBe(
          colour('light', 'danger'),
        );
        // The label is the control's accessible name.
        expect(screen.getByLabelText('البريد الإلكتروني')).toBeTruthy();
      },
    );
  });
});

describe('Input', () => {
  it('is 52 high, reports each change, and turns the border red on error', async () => {
    const onChangeText = jest.fn();
    await inBothDirections(
      () => (
        <>
          <Input value="" onChangeText={onChangeText} placeholder="الاسم" />
          <Input value="" onChangeText={() => undefined} placeholder="خطأ" error />
        </>
      ),
      async () => {
        const input = screen.getByPlaceholderText('الاسم');
        expect(styleOf(input)['height']).toBe(tokens.size['control-lg']);
        expect(styleOf(input)['borderColor']).toBe(colour('light', 'border-strong'));
        expect(styleOf(screen.getByPlaceholderText('خطأ'))['borderColor']).toBe(
          colour('light', 'danger'),
        );
        await fireEvent.changeText(input, 'أمل');
      },
    );
    expect(onChangeText).toHaveBeenCalledWith('أمل');
  });

  it('keeps an LTR value left to right, and never edits when disabled', async () => {
    await inBothDirections(
      () => (
        <>
          <Input
            value="a@b.test"
            onChangeText={() => undefined}
            placeholder="email"
            ltr
            keyboard="email"
          />
          <Input value="x" onChangeText={() => undefined} placeholder="off" disabled />
        </>
      ),
      () => {
        const email = screen.getByPlaceholderText('email');
        expect(styleOf(email)['writingDirection']).toBe('ltr');
        expect(email.props['keyboardType']).toBe('email-address');
        expect(email.props['autoCapitalize']).toBe('none');
        const off = screen.getByPlaceholderText('off');
        expect(off.props['editable']).toBe(false);
        expect(styleOf(off)['backgroundColor']).toBe(colour('light', 'surface-strong'));
      },
    );
  });

  it('is 44 high at md and grows for multiple lines', async () => {
    await inBothDirections(
      () => (
        <>
          <Input value="" onChangeText={() => undefined} placeholder="md" size="md" />
          <Input value="" onChangeText={() => undefined} placeholder="multi" multiline />
        </>
      ),
      () => {
        expect(styleOf(screen.getByPlaceholderText('md'))['height']).toBe(
          tokens.size['control-md'],
        );
        const multi = screen.getByPlaceholderText('multi');
        expect(multi.props['multiline']).toBe(true);
        expect(styleOf(multi)['height']).toBeUndefined();
      },
    );
  });
});

describe('Input, bare (002:T242)', () => {
  it('has no edge and no fill of its own, focused or in error; another field keeps both', async () => {
    await inBothDirections(
      () => (
        <>
          <Input value="" onChangeText={() => undefined} placeholder="bare" bare error />
          <Input value="" onChangeText={() => undefined} placeholder="own" />
        </>
      ),
      async () => {
        await fireEvent(screen.getByPlaceholderText('bare'), 'focus');
        expect(styleOf(screen.getByPlaceholderText('bare'))).toMatchObject({
          borderWidth: 0,
          backgroundColor: 'transparent',
        });
        expect(styleOf(screen.getByPlaceholderText('own'))).toMatchObject({
          borderWidth: tokens.borderWidth.hairline,
          backgroundColor: colour('light', 'surface'),
        });
      },
    );
  });
});

describe('InputGroup', () => {
  it('holds a leading icon, the control and a trailing button in one border', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <InputGroup
          value=""
          onChangeText={() => undefined}
          placeholder="ابحث"
          leadingIcon={{ name: 'search' }}
          trailing={{ icon: { name: 'eye' }, accessibilityLabel: 'إظهار', onPress }}
          surface
        />
      ),
      async (rendered) => {
        const group = nodesOf(rendered).find(
          (node) => styleOf(node)['backgroundColor'] === colour('light', 'surface'),
        );
        expect(styleOf(group ?? { props: {} })).toMatchObject({
          flexDirection: 'row',
          paddingStart: tokens.space['5'],
          paddingEnd: tokens.space['1'],
        });
        await fireEvent.press(screen.getByRole('button', { name: 'إظهار' }));
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('Otp', () => {
  it('draws six cells left to right in either direction, the next one active', async () => {
    await inBothDirections(
      () => <Otp value="12" onChange={() => undefined} />,
      (rendered) => {
        const row = nodesOf(rendered).find((node) => styleOf(node)['direction'] === 'ltr');
        expect(row).toBeDefined();
        const cells = nodesOf(rendered).filter(
          (node) => styleOf(node)['height'] === tokens.size['otp-height'],
        );
        expect(cells).toHaveLength(6);
        expect(styleOf(cells[0] ?? { props: {} })['backgroundColor']).toBe(
          colour('light', 'surface'),
        );
        expect(styleOf(cells[2] ?? { props: {} })['borderColor']).toBe(colour('light', 'primary'));
        // Drawn, and hidden from the screen reader: the field carries the code.
        expect(screen.getByText('1', { includeHiddenElements: true })).toBeTruthy();
      },
    );
  });

  it('takes its name from the Field and its value from the code; the cells are not read (review of B6, 7)', async () => {
    await inBothDirections(
      () => (
        <Field label="رمز التحقق">
          <Otp value="12" onChange={() => undefined} />
        </Field>
      ),
      (rendered) => {
        const input = screen.getByLabelText('رمز التحقق');
        expect(input.props['accessibilityValue']).toEqual({ text: '12' });
        expect(
          nodesOf(rendered).filter((node) => styleOf(node)['height'] === tokens.size['otp-height']),
        ).toHaveLength(6);
        expect(screen.queryByText('1')).toBeNull();
      },
    );
  });

  // R1 T203 (SRS DEC-135; FR-AUTH-1 as amended): the boxes never turn red. A wrong code is said in
  // words under them; an old caller's `error` and a Field's error leave the edges as they are.
  it('takes digits only, up to six, and never turns a cell red (T203)', async () => {
    const onChange = jest.fn();
    const stale = { error: true } as object;
    await inBothDirections(
      () => (
        <Field label="رمز التحقق" error="الرمز غير صحيح.">
          <Otp value="12" onChange={onChange} {...stale} />
        </Field>
      ),
      async (rendered) => {
        await fireEvent.changeText(screen.getByTestId('otp-input'), '12a34567');
        const cells = nodesOf(rendered).filter(
          (node) => styleOf(node)['height'] === tokens.size['otp-height'],
        );
        expect(cells).toHaveLength(6);
        for (const cell of cells) {
          expect(styleOf(cell)['borderColor']).not.toBe(colour('light', 'danger'));
        }
        expect(styleOf(cells[2] ?? { props: {} })['borderColor']).toBe(colour('light', 'primary'));
      },
    );
    expect(onChange).toHaveBeenLastCalledWith('123456');
  });

  // Deep review 3, L6-5: an Arabic or a Persian keyboard's digits, typed, pasted or filled whole.
  it.each([
    ['Arabic', '٤٨٢٠١٩'],
    ['Persian', '۴۸۲۰۱۹'],
    ['a mixed paste', ' ٤٨٢-019 '],
  ])('takes %s digits as 0-9', async (_name, typed) => {
    const onChange = jest.fn();
    await renderIn('rtl', <Otp value="" onChange={onChange} />);
    await fireEvent.changeText(screen.getByTestId('otp-input'), typed);
    expect(onChange).toHaveBeenLastCalledWith('482019');
  });
});

describe('the new look (T198)', () => {
  it('edges each code box medium grey at 1.5, the active one green at 2', async () => {
    await inBothDirections(
      () => <Otp value="12" onChange={() => undefined} />,
      (rendered) => {
        const cells = nodesOf(rendered).filter(
          (node) => styleOf(node)['height'] === tokens.size['otp-height'],
        );
        for (const index of [0, 1, 3, 4, 5]) {
          expect(styleOf(cells[index] ?? { props: {} })).toMatchObject({
            borderWidth: tokens.borderWidth.code,
            borderColor: colour('light', 'border-code'),
          });
        }
        expect(styleOf(cells[2] ?? { props: {} })).toMatchObject({
          borderWidth: tokens.borderWidth['code-active'],
          borderColor: colour('light', 'primary'),
        });
      },
    );
  });

  it('gives a focused field one green border and nothing around it', async () => {
    await inBothDirections(
      () => (
        <>
          <Input value="" onChangeText={() => undefined} placeholder="الاسم" />
          <InputGroup value="" onChangeText={() => undefined} placeholder="ابحث" surface />
        </>
      ),
      async (rendered) => {
        const input = screen.getByPlaceholderText('الاسم');
        await fireEvent(input, 'focus');
        expect(styleOf(input)).toMatchObject({
          borderWidth: tokens.borderWidth['field-focus'],
          borderColor: colour('light', 'primary'),
        });
        expect(styleOf(input)['boxShadow']).toBeUndefined();
        await fireEvent(screen.getByPlaceholderText('ابحث'), 'focus');
        const group = nodesOf(rendered).find(
          (node) => styleOf(node)['backgroundColor'] === colour('light', 'surface'),
        );
        expect(styleOf(group ?? { props: {} })).toMatchObject({
          borderWidth: tokens.borderWidth['field-focus'],
          borderColor: colour('light', 'primary'),
        });
        expect(styleOf(group ?? { props: {} })['boxShadow']).toBeUndefined();
      },
    );
  });

  it('types in the loaded face: Arabic in Arabic, Latin in English, an address and the code in Latin', async () => {
    await inBothDirections(
      () => (
        <>
          <Input value="" onChangeText={() => undefined} placeholder="الاسم" />
          <Input
            value=""
            onChangeText={() => undefined}
            placeholder="البريد"
            keyboard="email"
            ltr
          />
          <InputGroup value="" onChangeText={() => undefined} placeholder="ابحث" />
          <Otp value="" onChange={() => undefined} />
        </>
      ),
      (_rendered, direction) => {
        const face = fontFamily(direction === 'rtl' ? 'arabic' : 'latin', 'regular');
        const latin = fontFamily('latin', 'regular');
        expect(styleOf(screen.getByPlaceholderText('الاسم'))['fontFamily']).toBe(face);
        expect(styleOf(screen.getByPlaceholderText('ابحث'))['fontFamily']).toBe(face);
        expect(styleOf(screen.getByPlaceholderText('البريد'))['fontFamily']).toBe(latin);
        expect(styleOf(screen.getByTestId('otp-input'))['fontFamily']).toBe(latin);
      },
    );
  });
});

describe('Upload', () => {
  it('is a dashed target; solid in the primary colours once done', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <>
          <Upload label="ارفع الوثيقة" hint="PDF فقط" onPress={onPress} />
          <Upload label="تم" done tile onPress={onPress} />
        </>
      ),
      async () => {
        const empty = screen.getByRole('button', { name: /ارفع الوثيقة/ });
        expect(styleOf(empty)['borderStyle']).toBe('dashed');
        expect(styleOf(empty)['minHeight']).toBe(tokens.size['control-lg']);
        const done = screen.getByRole('button', { name: /تم/ });
        expect(styleOf(done)).toMatchObject({
          borderStyle: 'solid',
          backgroundColor: colour('light', 'primary-subtle'),
          height: tokens.size['upload-tile'],
        });
        await fireEvent.press(empty);
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

describe('FileRow', () => {
  it('names the document, its meta, and its action', async () => {
    const onPress = jest.fn();
    await inBothDirections(
      () => (
        <FileRow
          name="ijazah.pdf"
          meta="تم الرفع · 1.2 م.ب"
          action={{ icon: { name: 'trash' }, accessibilityLabel: 'حذف الملف', onPress }}
        />
      ),
      async () => {
        expect(screen.getByText('ijazah.pdf')).toBeTruthy();
        expect(styleOf(screen.getByText('تم الرفع · 1.2 م.ب'))['color']).toBe(
          colour('light', 'text-muted'),
        );
        await fireEvent.press(screen.getByRole('button', { name: 'حذف الملف' }));
      },
    );
    expect(onPress).toHaveBeenCalledTimes(2);
  });
});

// 002:T267 (PR #185 r1 M5, m2).
describe('a number written in a low field', () => {
  it('is not cut by the field: the stepper’s has no padding above or below it', async () => {
    await inBothDirections(
      () => (
        <Stepper
          value={8}
          min={1}
          max={20}
          onChange={() => undefined}
          onEmpty={() => undefined}
          accessibilityLabel="العدد"
        />
      ),
      () => {
        expect(styleOf(screen.getByLabelText('العدد'))).toMatchObject({
          paddingVertical: 0,
          includeFontPadding: false,
          textAlignVertical: 'center',
        });
      },
    );
  });

  it('takes a finger on the touch size in a row, over a lower drawn field', async () => {
    await inBothDirections(
      () => (
        <Input
          size="row"
          value="120"
          onChangeText={() => undefined}
          error
          accessibilityLabel="السعر"
        />
      ),
      (rendered) => {
        expect(styleOf(screen.getByLabelText('السعر'))['height']).toBe(tokens.size.touch);
        const drawn = nodesOf(rendered).find(
          (node) => styleOf(node)['height'] === tokens.size.segment,
        );
        expect(drawn?.props['pointerEvents']).toBe('none');
        expect(styleOf(drawn ?? { props: {} })['borderColor']).toBe(colour('light', 'danger'));
      },
    );
  });
});
