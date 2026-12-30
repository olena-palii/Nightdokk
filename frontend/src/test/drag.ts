import { fireEvent } from '@testing-library/react';

export function dragWithMouse(from: Element, to: Element) {
  const mouse = { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: 1 };
  document.elementFromPoint = () => to;
  HTMLElement.prototype.setPointerCapture = () => undefined;
  fireEvent.pointerDown(from, { ...mouse, clientX: 10, clientY: 10 });
  fireEvent.pointerMove(from, { ...mouse, clientX: 60, clientY: 10 });
  fireEvent.pointerUp(from, { ...mouse, buttons: 0, clientX: 60, clientY: 10 });
  Reflect.deleteProperty(document, 'elementFromPoint');
  Reflect.deleteProperty(HTMLElement.prototype, 'setPointerCapture');
}
