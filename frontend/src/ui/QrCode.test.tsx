import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { QrCode } from './QrCode';

it('draws a different code for a different text and the same one for the same text', () => {
  render(
    <>
      <QrCode text="http://192.168.1.20:5180/connect/one" label="first" />
      <QrCode text="http://192.168.1.20:5180/connect/two" label="second" />
      <QrCode text="http://192.168.1.20:5180/connect/one" label="again" />
    </>,
  );
  const drawn = (name: string) => screen.getByRole('img', { name }).innerHTML;
  expect(drawn('second')).not.toBe(drawn('first'));
  expect(drawn('again')).toBe(drawn('first'));
});
